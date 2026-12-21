// Per-client reminder emails set by the coach (daily and weekly) against a real, disposable Postgres.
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
const as = (user, sql, params = [], aal = 'aal2') => asRole('authenticated', { sub: user, aal }, sql, params)
const anon = (sql, params) => asRole('anon', null, sql, params)

const TOKEN = 'job-token-for-tests-only-0123456789abcdef'
const U = {}, C = {}, M = {}
let WS, WX
const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
const user = async (key) => { U[key] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[key], `rm-${key}@example.com`]) }
async function client(key, ws) {
  await user(key)
  M[key] = await member(ws, U[key], 'client')
  C[key] = (await su("insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at, created_at) values ($1,$2,$3,now(), now() - interval '20 days') returning id", [ws, M[key], `Test ${key}`])).rows[0].id
}
// Today in London at a given hour, as a timestamptz the job can be run "at".
const londonToday = async (hour) => (await su("select ((now() at time zone 'Europe/London')::date + make_interval(hours => $1)) at time zone 'Europe/London' t", [hour])).rows[0].t
const enqueue = (at) => anon('select public.job_enqueue_reminders($1, $2::timestamptz) n', [TOKEN, at])
const queued = async (key, kind) => (await su('select status, occurrence from public.email_outbox where user_id = $1 and kind = $2', [U[key], kind])).rows
const setRem = (who, client, daily, weekly, ws = WS) => as(who, 'select public.set_client_reminders($1, $2, $3, $4)', [ws, client, daily, weekly])
const today = async () => (await su("select (now() at time zone 'Europe/London')::date d")).rows[0].d

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  await user('coach'); await user('other')
  WS = (await su("insert into public.workspaces (name) values ('Reminder Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Reminder Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  M.coach = await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const k of ['d1', 'd2', 'd3', 'w1']) await client(k, WS)
})
after(async () => {
  await su('delete from public.email_outbox where workspace_id in ($1, $2)', [WS, WX])
  await pool.end()
})

test('only the owner sets a client’s reminders; defaults are daily off, weekly on', async () => {
  assert.deepEqual(await as(U.coach, 'select * from public.client_reminder_settings($1, $2)', [WS, C.d1]), [{ daily: false, weekly: true, client_opted_out: false }])
  await assert.rejects(setRem(U.d1, C.d1, true, true), /forbidden/)
  await assert.rejects(setRem(U.other, C.d1, true, true), /forbidden/)
  await assert.rejects(setRem(U.other, C.d1, true, true, WX), /reminders_invalid/)
  assert.deepEqual(await as(U.other, 'select * from public.client_reminder_settings($1, $2)', [WS, C.d1]), [])
  await setRem(U.coach, C.d1, true, true)
  await setRem(U.coach, C.d2, true, true)
  await setRem(U.coach, C.d3, false, true)
  await setRem(U.coach, C.w1, false, false)
  assert.equal((await su("select count(*)::int n from public.audit_log where workspace_id = $1 and action = 'reminders_set'", [WS])).rows[0].n, 4)
  // A client sees their own settings, not another client's; nobody writes the table directly.
  assert.equal((await as(U.d1, 'select client_id from public.client_reminders', [], 'aal1')).length, 1)
  await assert.rejects(as(U.coach, 'update public.client_reminders set daily = false'), /permission denied/)
})

test('the client’s own switch wins, and the coach can see it is off', async () => {
  await as(U.d2, "select public.set_email_reminders(false, 'test-1')", [], 'aal1')
  assert.equal((await as(U.coach, 'select client_opted_out from public.client_reminder_settings($1, $2)', [WS, C.d2]))[0].client_opted_out, true)
})

test('daily: queued in the evening for clients with it on who logged nothing today; not in the morning', async () => {
  await su('delete from public.email_outbox where workspace_id = $1', [WS])
  await enqueue(await londonToday(9))
  assert.equal((await queued('d1', 'daily_reminder')).length, 0, 'morning run sends no daily reminder')
  // d3 has daily off; d2 switched emails off themselves.
  await enqueue(await londonToday(19))
  await enqueue(await londonToday(20))
  const d1 = await queued('d1', 'daily_reminder')
  assert.equal(d1.length, 1, 'once per day however many evening runs')
  assert.equal(d1[0].occurrence.toISOString().slice(0, 10), (await today()).toISOString().slice(0, 10))
  assert.equal((await queued('d2', 'daily_reminder')).length, 0)
  assert.equal((await queued('d3', 'daily_reminder')).length, 0)
})

test('daily: logging something before the send cancels it', async () => {
  const d = await today()
  await su("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1, $2, 'steps', $3, 5000)", [WS, C.d1, d])
  // Only daily reminders: on a Monday the 09:00 run above also queues the weekly check-in reminder.
  const got = (await anon('select * from public.job_claim_emails($1, 200)', [TOKEN])).filter((r) => r.email.startsWith('rm-') && r.kind === 'daily_reminder')
  assert.equal(got.length, 0)
  assert.equal((await queued('d1', 'daily_reminder'))[0].status, 'cancelled')
})

test('daily: a reminder left over from an earlier day is not sent', async () => {
  await su("insert into public.email_outbox (user_id, workspace_id, kind, occurrence) values ($1, $2, 'daily_reminder', (now() at time zone 'Europe/London')::date - 1)", [U.d3, WS])
  await setRem(U.coach, C.d3, true, true)
  const got = (await anon('select * from public.job_claim_emails($1, 200)', [TOKEN])).filter((r) => r.email === 'rm-d3@example.com' && r.kind === 'daily_reminder')
  assert.equal(got.length, 0)
})

test('weekly: switched off by the coach means no Monday email; turning daily off drops a queued one', async () => {
  await su('delete from public.email_outbox where workspace_id = $1', [WS])
  // Next Monday 09:00 London: everyone here is missing last week's check-in.
  const [{ t }] = (await su("select (date_trunc('week', now() at time zone 'Europe/London') + interval '7 days 9 hours') at time zone 'Europe/London' t")).rows
  await enqueue(t)
  assert.equal((await queued('d1', 'checkin_reminder')).length, 1)
  assert.equal((await queued('w1', 'checkin_reminder')).length, 0, 'weekly off')
  await setRem(U.coach, C.d1, true, false)
  assert.equal((await queued('d1', 'checkin_reminder'))[0].status, 'cancelled')
})

test('settings chosen on the invitation apply when the client joins', async () => {
  const [{ invitation_id: inv }] = await as(U.coach, 'select * from public.create_invitation($1, $2)', [WS, 'rm-new@example.com'])
  await assert.rejects(as(U.other, 'select public.set_invitation_reminders($1, $2, true, false)', [WX, inv]), /reminders_invalid/)
  await as(U.coach, 'select public.set_invitation_reminders($1, $2, true, false)', [WS, inv])
  await user('nw')
  await su('update public.invitations set consumed_at = now(), consumed_by = $1 where id = $2', [U.nw, inv])
  const mid = await member(WS, U.nw, 'client')
  const cid = (await su("insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,'New Person',now()) returning id", [WS, mid])).rows[0].id
  assert.deepEqual((await su('select daily, weekly from public.client_reminders where client_id = $1', [cid])).rows[0], { daily: true, weekly: false })
  // Already used: can't be changed afterwards.
  await assert.rejects(as(U.coach, 'select public.set_invitation_reminders($1, $2, false, true)', [WS, inv]), /reminders_invalid/)
})

test('erasing a client removes their reminder settings', async () => {
  await su('delete from public.client_profiles where id = $1', [C.w1]).catch(() => {})
  const left = (await su('select count(*)::int n from public.client_reminders where client_id = $1', [C.w1])).rows[0].n
  const still = (await su('select count(*)::int n from public.client_profiles where id = $1', [C.w1])).rows[0].n
  assert.equal(left, still, 'settings go with the profile')
})
