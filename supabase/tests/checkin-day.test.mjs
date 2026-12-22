// Each client's check-in day against a real, disposable Postgres. Invented names and addresses only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { dueDate, openWeek } from '../../lib/app/checkin-day.ts'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = async (sql, params) => (await pool.query(sql, params)).rows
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
const TOKEN = 'job-token-for-tests-only-0123456789abcdef'
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const enqueue = (day, hour = 9) => asRole('anon', null, "select public.job_enqueue_reminders($1, ($2::date + make_interval(hours => $3)) at time zone 'Europe/London') n", [TOKEN, day, hour])
const U = {}, C = {}
let WS, WX
const user = async (k) => { U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `cd-${k}@example.com`]) }
const member = async (ws, k, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, U[k], role]))[0].id
async function client(k, day) {
  await user(k)
  C[k] = (await su("insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at, created_at, checkin_day) values ($1,$2,$3,now(), now() - interval '60 days', $4) returning id",
    [WS, await member(WS, k, 'client'), `Test ${k}`, day]))[0].id
}
const outbox = async (k, kind) => (await su('select occurrence::text o from public.email_outbox where user_id = $1 and workspace_id = $2 and kind = $3 order by 1', [U[k], WS, kind])).map((r) => r.o)

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  await su('update public.app_controls set email = true')
  await user('coach'); await user('other')
  WS = (await su("insert into public.workspaces (name) values ('Day Coaching') returning id"))[0].id
  WX = (await su("insert into public.workspaces (name) values ('Day Elsewhere') returning id"))[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await member(WS, 'coach', 'owner'); await member(WX, 'other', 'owner')
  await client('mon', 1); await client('thu', 4); await client('sun', 7)
})
after(async () => { await su('delete from public.email_outbox where workspace_id in ($1, $2)', [WS, WX]); await pool.end() })

test('the database and the app agree on due dates and on which week is open, for every day', async () => {
  for (let d = 1; d <= 7; d++) for (let i = 0; i < 7; i++) {
    const today = addDays('2026-12-14', i)
    const [r] = await su('select app.checkin_due($1::date, $2::smallint)::text due, app.latest_checkin_week($3::date, $2::smallint)::text wk', ['2026-12-14', d, today])
    assert.deepEqual([r.due, r.wk], [dueDate('2026-12-14', d), openWeek(today, d)], `day ${d} on ${today}`)
  }
})

test('only the owner sets the day, and only Monday to Sunday', async () => {
  const set = (who, ws, c, day) => as(who, 'select public.set_client_checkin_day($1, $2, $3)', [ws, c, day])
  await assert.rejects(set(U.mon, WS, C.mon, 3), /forbidden/)
  await assert.rejects(set(U.other, WS, C.mon, 3), /forbidden/)
  await assert.rejects(set(U.other, WX, C.mon, 3), /checkin_day_invalid/)
  for (const bad of [0, 8, null]) await assert.rejects(set(U.coach, WS, C.mon, bad), /checkin_day_invalid/)
  await assert.rejects(as(U.coach, 'update public.client_profiles set checkin_day = 3'), /permission denied/)
  await set(U.coach, WS, C.mon, 3)
  assert.equal((await as(U.mon, 'select checkin_day from public.client_profiles', [], 'aal1'))[0].checkin_day, 3)
  await set(U.coach, WS, C.mon, 1)
})

test('the day chosen on the invitation becomes the client’s day when they join; Monday otherwise', async () => {
  for (const [k, day] of [['new1', 5], ['new2', null]]) {
    await user(k)
    const [inv] = await as(U.coach, 'select * from public.create_invitation($1, $2)', [WS, `cd-${k}@example.com`])
    if (day) {
      await assert.rejects(as(U.other, 'select public.set_invitation_checkin_day($1, $2, $3)', [WS, inv.invitation_id, day]), /forbidden/)
      await as(U.coach, 'select public.set_invitation_checkin_day($1, $2, $3)', [WS, inv.invitation_id, day])
      assert.equal((await as(U.coach, 'select checkin_day from public.invitations where id = $1', [inv.invitation_id]))[0].checkin_day, day)
    }
    await as(U[k], "select public.redeem_invitation(token => $1, display_name => $2, adult => true, notice_version => 'test-1')", [inv.token, `Test ${k}`], 'aal1')
    const [row] = await su('select cp.checkin_day from public.client_profiles cp join public.memberships m on m.id = cp.membership_id where m.user_id = $1', [U[k]])
    assert.equal(row.checkin_day, day ?? 1)
    await assert.rejects(as(U.coach, 'select public.set_invitation_checkin_day($1, $2, 2)', [WS, inv.invitation_id]), /checkin_day_invalid/) // already used
    await su('update public.client_profiles set archived_at = now() where membership_id in (select id from public.memberships where user_id = $1)', [U[k]])
  }
})

test('this week’s check-in is refused, except on a Sunday for Sunday clients', async () => {
  const [{ t, wk, dow }] = await su("select app.local_today($1)::text t, date_trunc('week', app.local_today($1))::date::text wk, extract(isodow from app.local_today($1))::int dow", [WS])
  const send = (k) => as(U[k], 'select public.submit_weekly_checkin($1, $2, $3)', [WS, wk, '{}'], 'aal1')
  await assert.rejects(send('mon'), /week_out_of_window/, t)
  await assert.rejects(send('sun'), dow === 7 ? /answers_incomplete/ : /week_out_of_window/) // the gate passed when it gets as far as the answers
})

test('reminders go on each client’s own day, or the day after, once', async () => {
  await su('delete from public.email_outbox where workspace_id = $1', [WS])
  const [{ m }] = await su("select (date_trunc('week', app.local_today($1))::date - 14)::text m", [WS]) // a Monday in the past
  const lastWk = addDays(m, -7)
  await enqueue(m)
  assert.deepEqual([await outbox('mon', 'checkin_reminder'), await outbox('thu', 'checkin_reminder'), await outbox('sun', 'checkin_reminder')], [[lastWk], [], [lastWk]]) // sun: the day after Sunday
  await enqueue(addDays(m, 1))
  assert.deepEqual(await outbox('thu', 'checkin_reminder'), [])
  await enqueue(addDays(m, 3)); await enqueue(addDays(m, 4))
  assert.deepEqual(await outbox('thu', 'checkin_reminder'), [lastWk])
  await enqueue(addDays(m, 6))
  assert.deepEqual(await outbox('sun', 'checkin_reminder'), [lastWk, m]) // Sunday: about the week ending that day
  assert.deepEqual(await outbox('mon', 'checkin_reminder'), [lastWk])
})

test('the coach alert waits until two days after a missed check-in day, once a week', async () => {
  await su('delete from public.email_outbox where workspace_id = $1', [WS])
  const [{ m }] = await su("select (date_trunc('week', app.local_today($1))::date - 14)::text m", [WS])
  // Monday and Sunday clients sent theirs, so only the Thursday client can be missing.
  for (const k of ['mon', 'sun']) for (const w of [addDays(m, -7), m]) {
    await su('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1, $2, app.active_form($1), $3) on conflict do nothing', [WS, C[k], w])
  }
  await enqueue(addDays(m, 2)); await enqueue(addDays(m, 4))
  assert.deepEqual(await outbox('coach', 'coach_missed_checkins'), [])
  await enqueue(addDays(m, 5)); await enqueue(addDays(m, 6))
  assert.deepEqual(await outbox('coach', 'coach_missed_checkins'), [addDays(m, -7)])
})

test('a queued reminder is dropped if the coach moves the day to later', async () => {
  const [{ t, dow }] = await su('select app.local_today($1)::text t, extract(isodow from app.local_today($1))::int dow', [WS])
  const week = addDays(t, 1 - dow - 7)
  const after = async (day) => {
    await su("insert into public.email_outbox (user_id, workspace_id, kind, occurrence) values ($1, $2, 'checkin_reminder', $3) on conflict (user_id, workspace_id, kind, occurrence) where subject_id is null do update set status = 'queued'", [U.thu, WS, week])
    await as(U.coach, 'select public.set_client_checkin_day($1, $2, $3)', [WS, C.thu, day])
    return (await su('select status from public.email_outbox where user_id = $1 and occurrence = $2', [U.thu, week]))[0].status
  }
  assert.equal(await after(1), 'queued')
  if (dow < 6) assert.equal(await after(dow + 1), 'cancelled')
})

test('the export names the day, and AI assistance reads it', async () => {
  await su('update public.client_profiles set checkin_day = 4 where id = $1', [C.thu])
  const [r] = await su("select app.client_export($1) e, app.ai_client_bundle($1, current_date - 7, current_date) b", [C.thu])
  assert.equal(r.e.checkin_day, 'Thursday')
  assert.equal(r.b.client.checkin_day, 4)
  assert.equal(r.b.client.id, C.thu)
})
