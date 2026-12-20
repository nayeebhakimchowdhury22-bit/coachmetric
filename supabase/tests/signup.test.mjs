// Self-service coach sign-up (migration 0034): anyone can start, only for themselves, on the free
// Starter plan; founder approvals and claimed workspaces are never touched. Invented addresses only.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, p) => pool.query(sql, p)
async function as(user, sql, params = []) {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${user ? 'authenticated' : 'anon'}`)
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(user ? { sub: user, aal: 'aal1' } : {})])
    const r = await c.query(sql, params)
    await c.query('commit')
    return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const hook = async (email) => (await su('select public.hook_before_user_created($1) r', [{ user: { email } }])).rows[0].r
const approval = async (email) => (await su('select * from public.coach_approvals where email = $1', [email])).rows[0]
after(() => pool.end())

test('Starter is the free 5-client plan', async () => {
  const [p] = (await su("select name, monthly_price_pence, client_places, enabled from public.plans where code = 'starter'")).rows
  assert.deepEqual(p, { name: 'Starter', monthly_price_pence: 0, client_places: 5, enabled: true })
})

test('a stranger is refused an account until they start a sign-up', async () => {
  assert.ok((await hook('joiner1@example.com')).error)
  await as(null, "select public.start_coach_signup('Joiner1@Example.com ', ' Joiner Fitness ')")
  assert.deepEqual(await hook('joiner1@example.com'), {})
  const a = await approval('joiner1@example.com')
  assert.equal(a.source, 'self'); assert.equal(a.business_name, 'Joiner Fitness'); assert.equal(a.claimed_at, null)
})

test('a self sign-up claims a workspace on Starter, once', async () => {
  const uid = crypto.randomUUID()
  await as(null, "select public.start_coach_signup('joiner2@example.com', 'Two Coaching')")
  await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [uid, 'joiner2@example.com'])
  assert.equal((await as(uid, 'select public.has_coach_approval() ok'))[0].ok, true)
  const [{ claim_coach_workspace: ws }] = await as(uid, 'select public.claim_coach_workspace()')
  const [s] = (await su('select plan, status from public.workspace_subscriptions where workspace_id = $1', [ws])).rows
  assert.deepEqual(s, { plan: 'starter', status: 'active' })
  assert.equal((await su('select name from public.workspaces where id = $1', [ws])).rows[0].name, 'Two Coaching')
  await assert.rejects(as(uid, 'select public.claim_coach_workspace()'), /approval_invalid/)
  // Starting again cannot reopen or rename a claimed workspace.
  await su("update public.coach_approvals set approved_at = now() - interval '2 minutes' where email = 'joiner2@example.com'")
  await as(null, "select public.start_coach_signup('joiner2@example.com', 'Renamed')")
  const a = await approval('joiner2@example.com')
  assert.equal(a.business_name, 'Two Coaching'); assert.notEqual(a.claimed_at, null)
})

test('a founder approval keeps its name and plan', async () => {
  await su("select public.approve_coach('founderpick@example.com', 'Chosen Coaching')")
  await as(null, "select public.start_coach_signup('founderpick@example.com', 'Someone Else')")
  const a = await approval('founderpick@example.com')
  assert.equal(a.source, 'founder'); assert.equal(a.business_name, 'Chosen Coaching')
  const uid = crypto.randomUUID()
  await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [uid, 'founderpick@example.com'])
  const [{ claim_coach_workspace: ws }] = await as(uid, 'select public.claim_coach_workspace()')
  assert.equal((await su('select plan from public.workspace_subscriptions where workspace_id = $1', [ws])).rows[0].plan, 'professional')
})

test('bad input, paused sign-ups and floods are refused; approvals stay private', async () => {
  await assert.rejects(as(null, "select public.start_coach_signup('not-an-email', 'X')"), /email_invalid/)
  await assert.rejects(as(null, "select public.start_coach_signup('ok@example.com', '')"), /business_invalid/)
  await assert.rejects(as(null, `select public.start_coach_signup('ok@example.com', '${'x'.repeat(81)}')`), /business_invalid/)
  await assert.rejects(as(null, 'select * from public.coach_approvals'), /permission denied/)
  await su('update public.app_controls set signups = false')
  try { await assert.rejects(as(null, "select public.start_coach_signup('paused@example.com', 'P')"), /paused/) }
  finally { await su('update public.app_controls set signups = true') }
  await su("insert into public.coach_approvals (email, business_name, source) select 'flood' || g || '@example.com', 'F', 'self' from generate_series(1, 60) g")
  try { await assert.rejects(as(null, "select public.start_coach_signup('late@example.com', 'L')"), /busy/) }
  finally { await su("delete from public.coach_approvals where email like 'flood%'") }
})
