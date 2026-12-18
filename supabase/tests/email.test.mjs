// Reminder outbox and emergency stop tests (P10/P11) against a real, disposable Postgres.
// Run: npm run db:test. Every name and email here is invented. Nothing is sent anywhere.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({
  host: process.env.PGHOST || '/tmp/pg',
  port: +(process.env.PGPORT || 54329),
  user: process.env.PGUSER || 'postgres',
  database: process.env.PGDATABASE || 'cm_test',
  max: 8,
})
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()

async function asRole(role, claims, sql, params = []) {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${role}`)
    if (claims) await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)])
    const r = await c.query(sql, params)
    await c.query('commit')
    return r.rows
  } catch (e) {
    await c.query('rollback')
    throw e
  } finally {
    c.release()
  }
}
const as = (user, sql, params, aal = 'aal2') => asRole('authenticated', { sub: user, aal }, sql, params)
const anon = (sql, params) => asRole('anon', null, sql, params)

const TOKEN = 'job-token-for-tests-only-0123456789abcdef'
// Monday 4 Jan 2027, 09:00 UK time. The check-in week is the one starting Monday 28 Dec 2026.
const MONDAY = '2027-01-04T09:00:00Z'
const WEDNESDAY = '2027-01-06T09:00:00Z'
const SATURDAY = '2027-01-09T09:00:00Z'
const WEEK = '2026-12-28'

const U = {}, CP = {}, M = {}
let WS, Q
const enqueue = (at, token = TOKEN) => anon('select public.job_enqueue_reminders($1, $2::timestamptz) n', [token, at])
// Other test files leave their own workspaces in the same database; look only at ours.
const claim = async (max = 200) =>
  (await anon('select * from public.job_claim_emails($1, $2)', [TOKEN, max])).filter((r) => r.email.startsWith('em-'))
const report = (oid, ok, err = null) =>
  anon('select public.job_report_email($1, $2, $3, $4, $5)', [TOKEN, oid, ok, ok ? 'msg_test' : null, err])
const outbox = async (user, kind = 'checkin_reminder') =>
  (await su('select * from public.email_outbox where user_id = $1 and kind = $2', [user, kind])).rows[0]
const reset = async () => {
  await su('delete from public.email_outbox')
  await su('update public.app_controls set signups = true, invitations = true, joins = true, email = true')
}

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  for (const k of ['coach', 'c1', 'c2', 'c3', 'c4', 'c5']) {
    U[k] = id()
    await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `em-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Email Coaching') returning id")).rows[0].id
  await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [WS])
  for (const k of ['coach', 'c1', 'c2', 'c3', 'c4', 'c5']) {
    M[k] = (await su('insert into public.memberships (workspace_id, user_id, role) values ($1, $2, $3) returning id',
      [WS, U[k], k === 'coach' ? 'owner' : 'client'])).rows[0].id
    if (k !== 'coach')
      CP[k] = (await su(`insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at)
        values ($1, $2, $3, now()) returning id`, [WS, M[k], `Test ${k}`])).rows[0].id
  }
  Q = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  // c2 has already checked in for the week. c3 is archived. c4 turned reminders off.
  await su('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, $3, $4)',
    [WS, CP.c2, Q, WEEK])
  await su('update public.client_profiles set archived_at = now() where id = $1', [CP.c3])
  await as(U.c4, "select public.set_email_reminders(false, 'test-1')", [], 'aal1')
})
after(async () => {
  await reset()
  await pool.end()
})

test('the job functions refuse a wrong or missing token', async () => {
  await assert.rejects(enqueue(MONDAY, 'wrong-token-wrong-token-wrong-token-00'), /forbidden/)
  await assert.rejects(anon('select * from public.job_claim_emails($1, 5)', ['']), /forbidden/)
  await assert.rejects(anon('select public.job_report_email($1, $2, true)', ['x', id()]), /forbidden/)
})

test('nobody can read the outbox, suppressions, tokens or controls through the API', async () => {
  for (const t of ['email_outbox', 'email_suppressions', 'job_tokens', 'app_controls'])
    await assert.rejects(as(U.coach, `select * from public.${t}`), /permission denied/)
  await assert.rejects(as(U.c1, 'select * from app.missing_checkins($1, $2::date)', [WS, WEEK], 'aal1'), /permission denied/)
})

test('Monday: only eligible clients are queued, and a second run adds nothing', async () => {
  await reset()
  const [{ n }] = await enqueue(MONDAY)
  assert.ok(n >= 1)
  assert.equal((await outbox(U.c1))?.status, 'queued')
  assert.equal((await outbox(U.c1)).occurrence.toISOString().slice(0, 10), WEEK)
  assert.equal(await outbox(U.c2), undefined, 'already checked in')
  assert.equal(await outbox(U.c3), undefined, 'archived')
  assert.equal(await outbox(U.c4), undefined, 'reminders switched off')
  assert.equal(await outbox(U.coach, 'coach_missed_checkins'), undefined, 'coach alerts wait until Wednesday')
  const [{ n: again }] = await enqueue(MONDAY)
  assert.equal(again, 0)
})

test('Wednesday: the coach gets one alert; Saturday: nothing', async () => {
  await reset()
  await enqueue(WEDNESDAY)
  await enqueue(WEDNESDAY)
  const rows = (await su("select * from public.email_outbox where kind = 'coach_missed_checkins' and workspace_id = $1", [WS])).rows
  assert.equal(rows.length, 1)
  assert.equal(rows[0].user_id, U.coach)
  assert.equal(await outbox(U.c1), undefined)
  await reset()
  await enqueue(SATURDAY)
  assert.equal((await su('select count(*)::int n from public.email_outbox where workspace_id = $1', [WS])).rows[0].n, 0)
})

test('claim gives the address once, report records acceptance', async () => {
  await reset()
  await enqueue(MONDAY)
  const got = await claim()
  const mine = got.find((r) => r.email === 'em-c1@example.com')
  assert.ok(mine)
  assert.equal(mine.kind, 'checkin_reminder')
  assert.equal(mine.attempts, 1)
  assert.equal((await claim()).length, 0, 'a claimed row is not handed out twice')
  await report(mine.outbox_id, true)
  const row = await outbox(U.c1)
  assert.equal(row.status, 'accepted')
  assert.equal(row.provider_message_id, 'msg_test')
})

test('failures back off and the fifth is final', async () => {
  await reset()
  await enqueue(MONDAY)
  for (let i = 1; i <= 5; i++) {
    await su("update public.email_outbox set next_attempt_at = now() - interval '1 minute' where user_id = $1", [U.c1])
    const got = (await claim()).find((r) => r.email === 'em-c1@example.com')
    assert.equal(got.attempts, i)
    await report(got.outbox_id, false, '503')
    const row = await outbox(U.c1)
    assert.equal(row.status, i < 5 ? 'failed' : 'dead')
    assert.equal(row.last_error, '503')
    if (i === 1) assert.ok(row.next_attempt_at > new Date(Date.now() + 14 * 60000), 'waits about 15 minutes')
  }
  await su("update public.email_outbox set next_attempt_at = now() - interval '1 minute' where user_id = $1", [U.c1])
  assert.equal((await claim()).find((r) => r.email === 'em-c1@example.com'), undefined, 'dead is not retried')
})

test('a run that crashed mid-send is picked up again after 15 minutes', async () => {
  await reset()
  await enqueue(MONDAY)
  await claim()
  assert.equal((await claim()).length, 0)
  await su("update public.email_outbox set updated_at = now() - interval '16 minutes' where status = 'sending'")
  const again = (await claim()).find((r) => r.email === 'em-c1@example.com')
  assert.equal(again.attempts, 2)
})

test('rows that stop being due are cancelled, not sent', async () => {
  await reset()
  await enqueue(MONDAY)
  // c1 checks in after being queued; c5 is removed from the workspace (offboarding).
  const cid = (await su('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, $3, $4) returning id',
    [WS, CP.c1, Q, WEEK])).rows[0].id
  await su("update public.memberships set status = 'removed', removed_at = now() where id = $1", [M.c5])
  const got = await claim()
  assert.deepEqual(got.map((r) => r.email), [])
  assert.equal((await outbox(U.c1)).status, 'cancelled')
  assert.equal((await outbox(U.c5)).status, 'cancelled')
  await su('delete from public.weekly_checkins where id = $1', [cid])
  await su("update public.memberships set status = 'active', removed_at = null where id = $1", [M.c5])
})

test('a bounce suppression stops further email', async () => {
  await reset()
  await enqueue(MONDAY)
  await su("insert into public.email_suppressions (user_id, reason) values ($1, 'bounce')", [U.c1])
  assert.equal((await claim()).find((r) => r.email === 'em-c1@example.com'), undefined)
  assert.equal((await outbox(U.c1)).status, 'cancelled')
  await su('delete from public.email_suppressions where user_id = $1', [U.c1])
})

test('switching reminders off records consent and cancels anything queued', async () => {
  await reset()
  await enqueue(MONDAY)
  await as(U.c1, "select public.set_email_reminders(false, 'test-1')", [], 'aal1')
  assert.equal((await outbox(U.c1)).status, 'cancelled')
  assert.equal((await as(U.c1, 'select public.my_email_reminders() v', [], 'aal1'))[0].v, false)
  const c = (await su("select granted from public.consent_events where client_id = $1 and purpose = 'reminders' order by id desc limit 1", [CP.c1])).rows[0]
  assert.equal(c.granted, false)
  await as(U.c1, "select public.set_email_reminders(true, 'test-1')", [], 'aal1')
  assert.equal((await as(U.c1, 'select public.my_email_reminders() v', [], 'aal1'))[0].v, true)
})

test('emergency stop: email off queues nothing and cancels what is waiting', async () => {
  await reset()
  await enqueue(MONDAY)
  await su('update public.app_controls set email = false')
  assert.equal((await as(U.coach, 'select public.email_sending_on() v'))[0].v, false)
  assert.equal((await claim()).length, 0)
  assert.equal((await outbox(U.c1)).status, 'cancelled')
  await su('delete from public.email_outbox')
  const [{ n }] = await enqueue(MONDAY)
  assert.equal(n, 0)
  await su('update public.app_controls set email = true')
})

test('emergency stop: invitations, joins and sign-ups', async () => {
  await reset()
  await su('update public.app_controls set invitations = false')
  await assert.rejects(as(U.coach, 'select * from public.create_invitation($1, $2)', [WS, 'new-person@example.com']), /paused/)
  await su('update public.app_controls set invitations = true')
  await as(U.coach, 'select * from public.create_invitation($1, $2)', [WS, 'new-person@example.com'])

  const hook = (email) => su('select public.hook_before_user_created($1::jsonb) r', [JSON.stringify({ user: { email } })])
  assert.deepEqual((await hook('new-person@example.com')).rows[0].r, {})
  await su('update public.app_controls set signups = false')
  assert.equal((await hook('new-person@example.com')).rows[0].r.error.http_code, 403)
  await assert.rejects(su("insert into public.workspaces (name) values ('Paused Coaching')"), /paused/)

  await su('update public.app_controls set joins = false')
  const u = id()
  await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [u, 'em-joiner@example.com'])
  await assert.rejects(su("insert into public.memberships (workspace_id, user_id, role) values ($1, $2, 'client')", [WS, u]), /paused/)
  await reset()
})
