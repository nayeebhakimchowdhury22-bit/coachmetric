// Founder page data (migration 0035): platform admins with a second factor see every coach workspace with its
// plan and places used; nobody else can call it. Invented addresses only.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, p) => pool.query(sql, p)
async function as(user, sql, aal = 'aal2') {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${user ? 'authenticated' : 'anon'}`)
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(user ? { sub: user, aal } : {})])
    const r = await c.query(sql); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
after(() => pool.end())

test('founder sees each coach with plan and places used; others are refused', async () => {
  const admin = crypto.randomUUID(), coach = crypto.randomUUID()
  await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()), ($3, $4, now())', [admin, 'founder-admin@example.com', coach, 'fc-coach@example.com'])
  await su('insert into public.platform_admins (user_id) values ($1)', [admin])
  await as(null, "select public.start_coach_signup('fc-coach@example.com', 'Places Test Co')")
  const [{ claim_coach_workspace: ws }] = await as(coach, 'select public.claim_coach_workspace()', 'aal1')
  const owner = (await su("select id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).rows[0].id
  for (let i = 0; i < 3; i++) await su("insert into public.invitations (workspace_id, email, token_digest, invited_by, expires_at) values ($1, $2, sha256(convert_to($2, 'UTF8')), $3, now() + interval '7 days')", [ws, `fc-inv${i}@example.com`, owner])
  const rows = await as(admin, 'select * from public.founder_coaches()')
  const r = rows.find((x) => x.workspace_id === ws)
  assert.equal(r.business_name, 'Places Test Co')
  assert.equal(r.owner_email, 'fc-coach@example.com')
  assert.equal(r.plan, 'starter'); assert.equal(r.places, 5)
  assert.equal(Number(r.open_invites), 3); assert.equal(Number(r.active_clients), 0)
  assert.equal(r.source, 'self')
  await assert.rejects(as(coach, 'select * from public.founder_coaches()'), /forbidden/)
  await assert.rejects(as(admin, 'select * from public.founder_coaches()', 'aal1'), /forbidden/)
  await assert.rejects(as(null, 'select * from public.founder_coaches()'), /permission denied/)
})
