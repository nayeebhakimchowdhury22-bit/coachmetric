// Rate limit tests (P11) against a real, disposable Postgres. Invented people only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({
  host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329),
  user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4,
})
const su = (sql, params) => pool.query(sql, params)
async function as(user, sql, params = []) {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal: 'aal2' })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const U = {}
let WS, CL

before(async () => {
  for (const k of ['coach', 'client']) {
    U[k] = crypto.randomUUID()
    await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `rl-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Limits Coaching') returning id")).rows[0].id
  await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [WS])
  await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'owner')", [WS, U.coach])
  const m = (await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'client') returning id", [WS, U.client])).rows[0].id
  CL = (await su("insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,'Rory Example',now()) returning id", [WS, m])).rows[0].id
})
after(() => pool.end())

test('invitations: 30 an hour per business, resends included', async () => {
  for (let i = 0; i < 30; i++) await as(U.coach, "select * from public.create_invitation($1, 'rl-resend@example.com')", [WS])
  await assert.rejects(as(U.coach, "select * from public.create_invitation($1, 'rl-resend@example.com')", [WS]), /rate_limited/)
  // The refused attempt changed nothing: still exactly one open invitation for that address.
  assert.equal((await su("select count(*)::int n from public.invitations where workspace_id = $1 and email = 'rl-resend@example.com' and revoked_at is null", [WS])).rows[0].n, 1)
})

test('downloads: 30 an hour per person', async () => {
  for (let i = 0; i < 30; i++) await as(U.client, 'select public.export_my_data($1) is not null ok', [WS])
  await assert.rejects(as(U.client, 'select public.export_my_data($1)', [WS]), /rate_limited/)
  // Someone else's limit is separate.
  assert.equal((await as(U.coach, 'select public.export_client_data($1) is not null ok', [CL]))[0].ok, true)
})

test('data requests: 10 a day per person', async () => {
  const kinds = ['access', 'erasure', 'rectification', 'restriction', 'objection']
  let n = 0
  for (let round = 0; round < 2; round++) for (const k of kinds) {
    const id = (await as(U.client, 'select public.submit_rights_request($1, $2) id', [WS, k]))[0].id
    await as(U.client, 'select public.withdraw_rights_request($1)', [id]); n++
  }
  assert.equal(n, 10)
  await assert.rejects(as(U.client, "select public.submit_rights_request($1, 'access')", [WS]), /rate_limited/)
})

test('counters are private and old windows are cleared', async () => {
  await assert.rejects(as(U.coach, 'select * from public.rate_counters'), /permission denied/)
  await su("insert into public.rate_counters (bucket, window_start, hits) values ('test:old', now() - interval '3 hours', 99)")
  await su("select app.rate_limit('test:old', 5, 3600)")
  const rows = (await su("select hits from public.rate_counters where bucket = 'test:old'")).rows
  assert.deepEqual(rows.map((r) => r.hits), [1])
})
