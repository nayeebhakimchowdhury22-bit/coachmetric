// Billing state tests (P09) against a real, disposable Postgres. Invented ids only; no Stripe calls.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({
  host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329),
  user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4,
})
const su = (sql, params) => pool.query(sql, params)
async function asRole(role, claims, sql, params = []) {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query(`set local role ${role}`)
    if (claims) await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const anon = (sql, params) => asRole('anon', null, sql, params)
const TOKEN = 'job-token-for-billing-tests-0123456789abcdef'
const PRICE = 'price_TestProfessional39'
let WS, WX, COACH
const sync = (ws, o = {}) => anon('select public.billing_sync_plan($1,$2,$3,$4,$5,$6,$7,$8,$9) r', [
  TOKEN, ws, o.customer ?? 'cus_TestAAAA01', o.sub ?? 'sub_TestAAAA01', o.status ?? 'active',
  o.price ?? PRICE, o.periodEnd ?? '2027-01-18T00:00:00Z', o.cancel ?? false, 'plan' in o ? o.plan : 'professional']).then((r) => r[0].r)
const row = async (ws) => (await su('select * from public.workspace_subscriptions where workspace_id = $1', [ws])).rows[0]

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  COACH = crypto.randomUUID()
  await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [COACH, 'bill-coach@example.com'])
  for (const n of ['Billing Coaching', 'Other Billing']) {
    const id = (await su('insert into public.workspaces (name) values ($1) returning id', [n])).rows[0].id
    await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [id])
    if (!WS) WS = id; else WX = id
  }
  await su("insert into public.memberships (workspace_id, user_id, role) values ($1, $2, 'owner')", [WS, COACH])
})
after(async () => { await pool.end() })

test('billing functions refuse a wrong token, and the API cannot read the event log', async () => {
  await assert.rejects(anon('select public.billing_sync_plan($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    ['wrong-token-wrong-token-wrong-token-xx', WS, 'cus_X1234567', 'sub_X1234567', 'active', PRICE, null, false, 'professional']), /forbidden/)
  await assert.rejects(anon("select public.billing_begin_event('nope', 'evt_Test12345678', 'x')"), /forbidden/)
  await assert.rejects(asRole('authenticated', { sub: COACH, aal: 'aal2' }, 'select * from public.billing_events'), /permission denied/)
})

test('an event is handled once: the second delivery reports done', async () => {
  const begin = () => anon('select public.billing_begin_event($1, $2, $3) r', [TOKEN, 'evt_TestOnce000001', 'invoice.paid']).then((r) => r[0].r)
  assert.equal(await begin(), 'new')
  assert.equal(await begin(), 'new', 'not finished yet, so a retry still handles it')
  await anon('select public.billing_finish_event($1, $2, $3, $4)', [TOKEN, 'evt_TestOnce000001', 'synced_active', WS])
  assert.equal(await begin(), 'done')
  const ev = (await su("select outcome, workspace_id from public.billing_events where provider_event_id = 'evt_TestOnce000001'")).rows[0]
  assert.deepEqual([ev.outcome, ev.workspace_id], ['synced_active', WS])
})

test('an unpaid checkout keeps pilot access; payment makes it active', async () => {
  assert.equal(await sync(WS, { status: 'incomplete' }), 'incomplete_ignored')
  assert.equal((await row(WS)).status, 'trialing')
  assert.equal(await sync(WS), 'synced_active')
  const r = await row(WS)
  assert.equal(r.status, 'active')
  assert.equal(r.provider_customer_ref, 'cus_TestAAAA01')
  assert.equal(r.provider_subscription_ref, 'sub_TestAAAA01')
  assert.equal(r.price_ref, PRICE)
})

test('only a known plan is accepted, and Starter can never be bought', async () => {
  for (const plan of [null, 'starter', 'enterprise']) assert.equal(await sync(WS, { plan }), 'price_not_allowed', String(plan))
  assert.equal((await row(WS)).plan, 'professional')
})

test('the price list: Starter free for 5, Pro £25 for 40, Elite £50 for 150', async () => {
  const p = (await su('select code, name, monthly_price_pence, client_places, enabled from public.plans order by client_places')).rows
  assert.deepEqual(p.map((x) => [x.code, x.name, x.monthly_price_pence, x.client_places, x.enabled]), [
    ['starter', 'Starter', 0, 5, true], ['professional', 'Pro', 2500, 40, true], ['business', 'Elite', 5000, 150, true]])
})

test('upgrade and downgrade follow the plan Stripe reports, and places follow with them', async () => {
  const invite = (n) => asRole('authenticated', { sub: COACH, aal: 'aal2' }, 'select * from public.create_invitation($1, $2)', [WS, `up-${n}@example.com`])
  // 40 open invitations, in batches because the business may only send 30 an hour.
  const unlimit = () => su('delete from public.rate_counters where bucket = $1', [`invite:${WS}`])
  for (const [a, b] of [[1, 20], [21, 40]]) { await unlimit(); await su(`insert into public.invitations (workspace_id, email, token_digest, invited_by, created_at, expires_at)
    select $1, 'fill-' || g || '@example.com', sha256(convert_to('fill-' || g, 'UTF8')), (select id from public.memberships where workspace_id = $1), now() - interval '2 days', now() + interval '5 days'
    from generate_series($2::int, $3::int) g`, [WS, a, b]) }
  await unlimit()
  await assert.rejects(invite(1), /plan_capacity/, 'Pro is full at 40')
  assert.equal(await sync(WS, { plan: 'business', price: 'price_TestElite00050' }), 'synced_active')
  assert.deepEqual([(await row(WS)).plan, (await row(WS)).price_ref], ['business', 'price_TestElite00050'])
  await invite(1)
  assert.equal(await sync(WS), 'synced_active')
  assert.equal((await row(WS)).plan, 'professional')
  await assert.rejects(invite(2), /plan_capacity/, 'back on Pro, nothing new until there is room')
  await su('delete from public.invitations where workspace_id = $1', [WS])
})

test('a customer can never be attached to another business', async () => {
  assert.equal(await sync(WX, { customer: 'cus_TestAAAA01', sub: 'sub_TestBBBB01' }), 'customer_mismatch')
  assert.equal(await sync(WS, { customer: 'cus_TestZZZZ99' }), 'customer_mismatch')
  assert.equal((await row(WX)).status, 'trialing')
})

test('failed renewal: past due with a 7-day deadline, and no new clients', async () => {
  assert.equal(await sync(WS, { status: 'past_due' }), 'synced_past_due')
  const r = await row(WS)
  assert.ok(r.grace_until > new Date(Date.now() + 6.9 * 86400000) && r.grace_until < new Date(Date.now() + 7.1 * 86400000))
  const first = r.grace_until
  await sync(WS, { status: 'past_due' })
  assert.deepEqual((await row(WS)).grace_until, first, 'a second failure does not extend the deadline')
  await assert.rejects(asRole('authenticated', { sub: COACH, aal: 'aal2' }, 'select * from public.create_invitation($1, $2)',
    [WS, 'new-client@example.com']), /plan_capacity/)
  assert.equal(await sync(WS), 'synced_active')
  assert.equal((await row(WS)).grace_until, null)
  await asRole('authenticated', { sub: COACH, aal: 'aal2' }, 'select * from public.create_invitation($1, $2)', [WS, 'new-client@example.com'])
})

test('cancel at period end keeps the plan until it ends; then the coach is on free Starter', async () => {
  await sync(WS, { cancel: true })
  assert.equal((await row(WS)).cancel_at_period_end, true)
  assert.equal((await row(WS)).plan, 'professional')
  assert.equal(await sync(WS, { status: 'canceled', plan: null }), 'ended_to_starter', 'ending never depends on the price')
  const r = await row(WS)
  assert.deepEqual([r.plan, r.status, r.provider_subscription_ref, r.price_ref, r.current_period_end, r.cancel_at_period_end], ['starter', 'active', null, null, null, false])
  assert.equal(r.provider_customer_ref, 'cus_TestAAAA01', 'the billing account is kept for invoices and resubscribing')
  assert.equal(await sync(WS, { status: 'canceled' }), 'other_subscription_ignored', 'a repeat changes nothing')
})

test('an abandoned checkout never takes away Starter or pilot access', async () => {
  assert.equal(await sync(WS, { sub: 'sub_TestAband1', status: 'incomplete' }), 'incomplete_ignored')
  assert.equal(await sync(WS, { sub: 'sub_TestAband1', status: 'incomplete_expired' }), 'other_subscription_ignored')
  assert.deepEqual([(await row(WS)).plan, (await row(WS)).status], ['starter', 'active'])
  assert.equal(await sync(WX, { customer: 'cus_TestBBBB01', sub: 'sub_TestAband2', status: 'incomplete_expired' }), 'other_subscription_ignored')
  assert.deepEqual([(await row(WX)).plan, (await row(WX)).status], ['professional', 'trialing'])
})

test('resubscribing after cancellation takes the new subscription; a duplicate does not', async () => {
  assert.equal(await sync(WS, { sub: 'sub_TestAAAA02' }), 'synced_active')
  assert.equal((await row(WS)).provider_subscription_ref, 'sub_TestAAAA02')
  // A late event about the old, cancelled subscription changes nothing.
  assert.equal(await sync(WS, { sub: 'sub_TestAAAA01', status: 'canceled' }), 'other_subscription_ignored')
  assert.deepEqual([(await row(WS)).status, (await row(WS)).plan], ['active', 'professional'])
  // A second live subscription for the same business is flagged, not silently swapped in.
  assert.equal(await sync(WS, { sub: 'sub_TestAAAA03' }), 'duplicate_subscription')
  assert.equal((await row(WS)).provider_subscription_ref, 'sub_TestAAAA02')
})

test('the earlier webhook call still works while the app is being updated', async () => {
  const old = (price) => anon('select public.billing_sync($1,$2,$3,$4,$5,$6,$7,$8,$9) r',
    [TOKEN, WS, 'cus_TestAAAA01', 'sub_TestAAAA02', 'active', price, null, false, PRICE]).then((r) => r[0].r)
  assert.equal(await old(PRICE), 'synced_active')
  assert.equal(await old('price_SomethingElse1'), 'price_not_allowed')
})

test('the owner can read their own billing state; checkout switch is visible to them', async () => {
  const r = await asRole('authenticated', { sub: COACH, aal: 'aal2' },
    'select status, provider_customer_ref from public.workspace_subscriptions where workspace_id = $1', [WS])
  assert.equal(r[0].status, 'active')
  assert.equal((await asRole('authenticated', { sub: COACH, aal: 'aal2' }, 'select public.checkout_on() v'))[0].v, true)
  const other = await asRole('authenticated', { sub: COACH, aal: 'aal2' },
    'select 1 from public.workspace_subscriptions where workspace_id = $1', [WX])
  assert.equal(other.length, 0)
})
