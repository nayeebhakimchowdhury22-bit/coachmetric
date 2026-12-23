// Unsubscribing from an email without signing in (migration 0050), against a real, disposable Postgres. Invented people only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 2 })
const su = async (sql, p) => (await pool.query(sql, p)).rows
const TOKEN = 'job-token-for-tests-only-0123456789abcdef'
const U = crypto.randomUUID(), OTHER = crypto.randomUUID()
let WS
async function stop(person, what, token = TOKEN) {
  const c = await pool.connect()
  try { await c.query('begin'); await c.query('set local role anon'); await c.query('select public.job_stop_emails($1, $2, $3)', [token, person, what]); await c.query('commit') }
  catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const prefs = async (u) => (await su('select reminders, updates from public.email_preferences where user_id = $1', [u]))[0]
const queue = async () => {
  await su('delete from public.email_outbox where workspace_id = $1', [WS])
  await su(`insert into public.email_outbox (user_id, workspace_id, kind, occurrence, subject_id, plan_from, plan_to) values
    ($1,$2,'daily_reminder',current_date,null,null,null), ($1,$2,'message_received',current_date,gen_random_uuid(),null,null),
    ($1,$2,'plan_changed',current_date,gen_random_uuid(),'starter','professional'), ($3,$2,'message_received',current_date,gen_random_uuid(),null,null)`, [U, WS, OTHER])
}
const waiting = async () => (await su("select kind || case when user_id = $2 then '' else ' (other)' end k from public.email_outbox where workspace_id = $1 and status = 'queued' order by 1", [WS, U])).map((r) => r.k)
const history = async () => (await su("select granted, notice_version from public.consent_events where workspace_id = $1 and purpose = 'reminders'", [WS]))

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  WS = (await su("insert into public.workspaces (name) values ('Unsub') returning id"))[0].id
  for (const [u, n] of [[U, 'a'], [OTHER, 'b']]) await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [u, `un-${n}@example.com`])
  const m = (await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'client') returning id", [WS, U]))[0].id
  await su("insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,'Test Unsub',now())", [WS, m])
})
after(async () => { await su('delete from public.email_outbox where workspace_id = $1', [WS]); await pool.end() })

test('updates: that switch only, that person only, and what is waiting is dropped', async () => {
  await queue()
  await stop(U, 'updates')
  assert.deepEqual(await prefs(U), { reminders: true, updates: false })
  assert.equal(await prefs(OTHER), undefined)
  assert.deepEqual(await waiting(), ['daily_reminder', 'message_received (other)', 'plan_changed'])
  assert.equal((await history()).length, 0)
})
test('reminders: recorded in the consent history once, however often the mail app asks', async () => {
  await queue()
  await stop(U, 'reminders'); await stop(U, 'reminders')
  assert.deepEqual(await prefs(U), { reminders: false, updates: false })
  assert.deepEqual(await waiting(), ['message_received', 'message_received (other)', 'plan_changed'])
  assert.deepEqual(await history(), [{ granted: false, notice_version: 'email-unsubscribe' }])
})
test('needs the job token and a known kind; a deleted account is no error', async () => {
  await assert.rejects(stop(OTHER, 'updates', 'x'.repeat(40)), /forbidden/)
  await assert.rejects(stop(OTHER, 'plan_changed'), /invalid/)
  await stop(crypto.randomUUID(), 'updates')
  assert.equal(await prefs(OTHER), undefined)
})
