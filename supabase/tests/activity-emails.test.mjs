// Emails about new messages and finished reviews (migration 0044) against a real, disposable Postgres.
// Invented names and addresses only. Nothing is sent anywhere.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()
async function asRole(role, claims, sql, params = []) {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query(`set local role ${role}`)
    if (claims) await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const as = (user, sql, params = []) => asRole('authenticated', { sub: user, aal: 'aal1' }, sql, params)
const TOKEN = 'job-token-for-tests-only-0123456789abcdef'
const U = {}, C = {}, M = {}
let WS
const user = async (k) => { U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `ae-${k}@example.com`]) }
const member = async (k, role) => { M[k] = (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [WS, U[k], role])).rows[0].id }
const send = (who, body, client = null) => as(who, 'select public.send_message($1, $2, $3) id', [WS, client, body])
const read = (who, client = null) => as(who, 'select public.read_messages($1, $2)', [WS, client])
const box = async (k) => (await su('select kind, status from public.email_outbox where user_id = $1 order by created_at', [U[k]])).rows
// Moves everything back in time, as if `s` seconds had passed.
const pass = async (s) => {
  for (const [t, cols] of [['email_outbox', ['created_at', 'next_attempt_at']], ['messages', ['created_at']], ['message_threads', ['coach_read_at', 'client_read_at']]])
    await su(`update public.${t} set ${cols.map((c) => `${c} = ${c} - make_interval(secs => $2)`).join(', ')} where workspace_id = $1`, [WS, s])
}
const claim = async () => (await asRole('anon', null, 'select * from public.job_claim_emails($1, 200)', [TOKEN])).filter((r) => r.workspace_id === WS)
const clear = () => su('delete from public.email_outbox where workspace_id = $1', [WS])
async function checkin(key, week) {
  const q = (await su('select id from public.questionnaires limit 1')).rows[0].id
  return (await su('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1,$2,$3,$4) returning id', [WS, C[key], q, week])).rows[0].id
}
const review = (ck) => su('insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id, send_key) values ($1,$2,$3,$4)', [ck, WS, M.coach, id()])

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  WS = (await su("insert into public.workspaces (name, business_name) values ('Activity', 'Peak Form') returning id")).rows[0].id
  await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [WS])
  await user('coach'); await member('coach', 'owner')
  for (const k of ['c1', 'c2']) {
    await user(k); await member(k, 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, M[k], `Test ${k}`])).rows[0].id
  }
  await as(U.coach, 'select public.set_messaging($1, $2, true)', [WS, [C.c1, C.c2]])
})
after(async () => { await clear(); await pool.end() })

test('a message emails the other side, both ways, after a short wait', async () => {
  await send(U.coach, 'Private words', C.c1)
  assert.deepEqual(await claim(), [], 'held for 25 seconds')
  await pass(30)
  const [a, ...rest] = await claim()
  assert.equal(rest.length, 0)
  assert.deepEqual([a.email, a.kind, a.to_coach, a.business], ['ae-c1@example.com', 'message_received', false, 'Peak Form'])
  assert.ok(!JSON.stringify(a).includes('Private'))
  await send(U.c1, 'Thanks')
  await pass(30)
  const [b] = await claim()
  assert.deepEqual([b.email, b.to_coach, b.business], ['ae-coach@example.com', true, null])
  await clear()
})

test('no email when the other person reads it straight away', async () => {
  await send(U.coach, 'Are you there?', C.c1)
  await pass(10)
  await read(U.c1)
  await pass(20)
  assert.deepEqual(await claim(), [])
  assert.deepEqual(await box('c1'), [{ kind: 'message_received', status: 'cancelled' }])
  await clear()
})

test('several unread messages make one email; reading or 15 minutes starts again; clients are separate', async () => {
  await read(U.coach, C.c1); await read(U.coach, C.c2)
  await pass(1)
  await send(U.c1, 'One'); await send(U.c1, 'Two'); await send(U.c2, 'Hello')
  assert.equal((await box('coach')).length, 2, 'one per conversation')
  await pass(60)
  assert.equal((await claim()).length, 2)
  await send(U.c1, 'Three')
  assert.equal((await box('coach')).length, 2)
  await read(U.coach, C.c1); await pass(1)
  await send(U.c1, 'Four')
  assert.equal((await box('coach')).length, 3, 'read, so the next message emails')
  await pass(16 * 60)
  await send(U.c1, 'Five')
  assert.equal((await box('coach')).length, 4, 'unread for 15 minutes, so a new message emails again')
  await clear()
})

test('a finished review emails that client once, unless they have already read it', async () => {
  const one = await checkin('c1', '2026-11-02'), two = await checkin('c2', '2026-11-02')
  await clear()
  await review(one); await review(two)
  await su('update public.checkin_reviews set acknowledged_at = now() where checkin_id = $1', [two])
  const rows = await claim()
  assert.deepEqual(rows.map((r) => [r.email, r.kind, r.business]), [['ae-c1@example.com', 'checkin_reviewed', 'Peak Form']])
  assert.deepEqual(await claim(), [])
  await clear()
})

test('a published noticeboard item emails its audience once: everyone, or only the chosen clients', async () => {
  const save = (item, title, audience, people) => as(U.coach, "select public.save_board_item($1, $2, 'post', $3, 'Private text', null, null, null, null, null, $4, $5, null, false) id", [WS, item, title, audience, people]).then((r) => r[0].id)
  const status = (item, a) => as(U.coach, 'select public.set_board_status($1, $2, $3)', [WS, item, a])
  const all = await save(null, 'For all', 'everyone', null)
  assert.deepEqual(await claim(), [], 'a draft sends nothing')
  await status(all, 'publish')
  const rows = await claim()
  assert.deepEqual(rows.map((r) => [r.email, r.kind, r.business]).sort(), [['ae-c1@example.com', 'board_post', 'Peak Form'], ['ae-c2@example.com', 'board_post', 'Peak Form']])
  assert.ok(!/For all|Private/.test(JSON.stringify(rows)))
  await clear()
  await save(all, 'For all, edited', 'everyone', null)
  await status(all, 'archive'); await status(all, 'publish')
  assert.deepEqual(await claim(), [], 'editing or publishing again sends nothing, even once old outbox rows are gone')

  const one = await save(null, 'For one', 'selected', [C.c1])
  await status(one, 'publish')
  assert.deepEqual((await claim()).map((r) => r.email), ['ae-c1@example.com'])
  await save(one, 'For one', 'selected', [C.c1, C.c2])
  assert.deepEqual((await claim()).map((r) => r.email), ['ae-c2@example.com'], 'a client added later gets theirs')
  await clear()

  const gone = await save(null, 'Taken down', 'selected', [C.c1, C.c2])
  await status(gone, 'publish'); await save(gone, 'Taken down', 'selected', [C.c1])
  assert.deepEqual((await su("select status from public.email_outbox where workspace_id = $1", [WS])).rows.length, 2)
  await status(gone, 'archive')
  assert.deepEqual(await claim(), [], 'archived before it went')
  await clear()

  await as(U.c1, 'select public.set_email_updates(false)')
  const off = await save(null, 'Switch', 'everyone', null)
  await status(off, 'publish')
  await as(U.c2, 'select public.mark_alerts_read($1, null)', [WS])
  assert.deepEqual(await claim(), [], 'switched off, or already seen in the app')
  await as(U.c1, 'select public.set_email_updates(true)')
  await clear()
})

test('the switches are separate, and each person changes only their own', async () => {
  await send(U.coach, 'Queued', C.c1)
  await as(U.c1, "select public.set_email_reminders(false, 'test-1')")
  assert.equal((await box('c1'))[0].status, 'queued', 'switching reminders off leaves it')
  await as(U.c1, 'select public.set_email_updates(false)')
  assert.equal((await box('c1'))[0].status, 'cancelled')
  assert.equal((await as(U.c1, 'select public.my_email_updates() v'))[0].v, false)
  assert.equal((await as(U.c2, 'select public.my_email_updates() v'))[0].v, true)
  await clear()
  await send(U.coach, 'Another', C.c1)
  assert.deepEqual(await box('c1'), [])
  await assert.rejects(asRole('anon', null, 'select public.set_email_updates(true)'), /permission denied/)
  await as(U.c1, 'select public.set_email_updates(true)')
})

test('the emergency stop, a pause and a bounce all stop them', async () => {
  await send(U.coach, 'Hello', C.c2)
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c2])
  await pass(30)
  assert.deepEqual(await claim(), [])
  await su('update public.client_profiles set archived_at = null where id = $1', [C.c2])
  await clear()
  await su('update public.app_controls set email = false')
  try { await send(U.coach, 'Hello again', C.c2); assert.deepEqual(await box('c2'), []) } finally { await su('update public.app_controls set email = true') }
  await su("insert into public.email_suppressions (user_id, reason) values ($1, 'bounce')", [U.c2])
  await send(U.coach, 'And again', C.c2)
  assert.deepEqual(await box('c2'), [])
})

test('a plan change emails the coach once, whatever their switches say; other billing events send nothing', async () => {
  const sync = (status, plan, cancel = false) => asRole('anon', null, 'select public.billing_sync_plan($1,$2,$3,$4,$5,$6,$7,$8,$9) r',
    [TOKEN, WS, 'cus_PlanMail01', 'sub_PlanMail01', status, 'price_PlanMail0001', '2027-01-18T00:00:00Z', cancel, plan]).then((r) => r[0].r)
  await su("update public.workspace_subscriptions set plan = 'starter', status = 'active' where workspace_id = $1", [WS])
  await clear()
  await as(U.coach, 'select public.set_email_updates(false)')
  for (let i = 0; i < 3; i++) assert.equal(await sync('active', 'professional'), 'synced_active')
  await as(U.coach, 'select public.set_email_updates(false)')
  const [a, ...rest] = await claim()
  assert.equal(rest.length, 0, 'three Stripe events, one email')
  assert.deepEqual([a.email, a.kind, a.to_coach], ['ae-coach@example.com', 'plan_changed', true])
  assert.deepEqual(a.plan, { from: 'Starter', to: 'Pro', pence: 2500, places: 40, up: true, clients: 2 })
  await clear()

  await sync('past_due', 'professional'); await sync('active', 'professional', true)
  assert.deepEqual(await box('coach'), [], 'a failed payment or a cancellation booked for later is not a move')

  await sync('active', 'business'); await sync('active', 'professional')
  assert.deepEqual((await claim()).map((r) => [r.plan.from, r.plan.to]), [['Elite', 'Pro']], 'only the latest change goes')
  await clear()

  await sync('active', 'business'); await sync('active', 'professional'); await sync('active', 'business')
  assert.deepEqual((await claim()).map((r) => [r.plan.from, r.plan.to]), [['Pro', 'Elite']], 'there and back: still one')
  await clear(); await sync('active', 'professional'); await clear()

  await sync('canceled', null)
  assert.deepEqual((await claim()).map((r) => [r.plan.from, r.plan.to, r.plan.pence, r.plan.up]), [['Pro', 'Starter', 0, false]])
  assert.deepEqual(await box('c1'), [], 'clients hear nothing')
  await clear()

  await su("insert into public.email_suppressions (user_id, reason) values ($1, 'bounce')", [U.coach])
  await su("update public.workspace_subscriptions set plan = 'business' where workspace_id = $1", [WS])
  assert.deepEqual(await claim(), [], 'never to an address that bounces')
  await su('delete from public.email_suppressions where user_id = $1', [U.coach])
  await as(U.coach, 'select public.set_email_updates(true)')
})
