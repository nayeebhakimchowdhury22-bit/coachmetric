// CM18 in-app alerts against a real, disposable Postgres. Invented names only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()
async function as(user, sql, params = [], aal = 'aal2') {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}

const U = {}, C = {}, M = {}
let WS, WX, Q, monday
const mine = (u, w = WS) => as(u, 'select kind, event_key, client_id, subject_id, read_at from public.notifications where workspace_id = $1 order by created_at, kind', [w])
const checkin = async (client, week) => (await su('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1,$2,$3,$4) returning id', [WS, client, Q, week])).rows[0].id
const addClient = async (k, name, w = WS) => {
  U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `al-${k}@example.com`])
  M[k] = (await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'client') returning id", [w, U[k]])).rows[0].id
  C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [w, M[k], name])).rows[0].id
}

before(async () => {
  for (const k of ['coach', 'other']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `al-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Alert Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Alert Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  M.coach = (await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'owner') returning id", [WS, U.coach])).rows[0].id
  M.other = (await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'owner') returning id", [WX, U.other])).rows[0].id
  await addClient('c1', 'Uma Test'); await addClient('c2', 'Vic Test'); await addClient('x1', 'Wes Elsewhere', WX)
  Q = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  monday = (await su("select (date_trunc('week', now())::date - 7)::text d")).rows[0].d
})
after(() => pool.end())

test('joining alerts the owner once, about that client', async () => {
  const a = (await mine(U.coach)).filter((n) => n.kind === 'client_joined')
  assert.deepEqual(a.map((n) => n.client_id).sort(), [C.c1, C.c2].sort())
  assert.equal((await mine(U.other, WX)).filter((n) => n.kind === 'client_joined').length, 1)
})

test('a check-in alerts the owner once; the old bare insert is skipped', async () => {
  const ck = await checkin(C.c1, monday)
  // What the older functions still do: a row without an event key. It must not be stored.
  await su("insert into public.notifications (workspace_id, recipient_id, kind) values ($1,$2,'checkin_submitted')", [WS, M.coach])
  const a = (await mine(U.coach)).filter((n) => n.kind === 'checkin_submitted')
  assert.equal(a.length, 1)
  assert.deepEqual([a[0].event_key, a[0].client_id, a[0].subject_id], [`checkin:${ck}`, C.c1, ck])
  // The same event twice is still one alert.
  await su("select app.notify($1, $2, 'checkin_submitted', $3, $4, $5)", [WS, M.coach, `checkin:${ck}`, C.c1, ck])
  assert.equal((await mine(U.coach)).filter((n) => n.kind === 'checkin_submitted').length, 1)
})

test('skip, data request and starting questions alert the owner; feedback and a programme alert the client', async () => {
  const skip = (await su("insert into public.checkin_skip_requests (workspace_id, client_id, week_start, reason) values ($1,$2,$3,'travel') returning id", [WS, C.c2, monday])).rows[0].id
  const rr = (await su("insert into public.rights_requests (workspace_id, client_id, requested_by, kind) values ($1,$2,$3,'access') returning id", [WS, C.c2, U.c2])).rows[0].id
  const iq = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'intake' order by version desc limit 1")).rows[0].id
  const intake = (await su('insert into public.intake_submissions (workspace_id, client_id, questionnaire_id) values ($1,$2,$3) returning id', [WS, C.c2, iq])).rows[0].id
  const kinds = Object.fromEntries((await mine(U.coach)).map((n) => [n.kind, n.event_key]))
  assert.equal(kinds.skip_requested, `skip:${skip}`)
  assert.equal(kinds.rights_requested, `rights:${rr}`)
  assert.equal(kinds.intake_completed, `intake:${intake}`)

  const ck = (await su('select id from public.weekly_checkins where client_id = $1', [C.c1])).rows[0].id
  await su('insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id) values ($1,$2,$3)', [ck, WS, M.coach])
  const prog = (await su("insert into public.programmes (workspace_id, name) values ($1, 'Alert plan') returning id", [WS])).rows[0].id
  const ver = (await su('insert into public.programme_versions (workspace_id, programme_id, version, published_at) values ($1,$2,1,now()) returning id', [WS, prog])).rows[0].id
  const pa = (await su('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1,$2,$3,current_date) returning id', [WS, C.c1, ver])).rows[0].id
  const c1 = await mine(U.c1)
  assert.deepEqual(c1.map((n) => [n.kind, n.event_key, n.subject_id]), [['feedback_sent', `feedback:${ck}`, ck], ['programme_assigned', `assign:${pa}`, pa]])
})

test('nobody else can read an alert', async () => {
  assert.equal((await mine(U.c2)).filter((n) => n.kind !== 'feedback_sent' && n.kind !== 'programme_assigned').length, 0)
  assert.equal((await mine(U.other)).length, 0)
  assert.equal((await mine(U.x1, WS)).length, 0)
  // Without the second factor the owner reads nothing either.
  assert.equal((await as(U.coach, 'select * from public.notifications', [], 'aal1')).length, 0)
  // A client whose place is removed loses their alerts with it.
  await su("update public.memberships set status = 'removed', removed_at = now() where id = $1", [M.c1])
  assert.equal((await mine(U.c1)).length, 0)
  await su("update public.memberships set status = 'active', removed_at = null where id = $1", [M.c1])
})

test('reading an alert never resolves the review', async () => {
  const before = (await as(U.coach, 'select checkin_id from public.review_queue($1, 50)', [WS])).length
  await assert.rejects(as(U.coach, "update public.notifications set read_at = now() where recipient_id = $1", [M.coach]), /permission denied/)
  await assert.rejects(as(U.c2, 'select public.mark_alerts_read($1, null)', [WX]), /forbidden/)
  // The client marking all of theirs touches only their own.
  await as(U.c1, 'select public.mark_alerts_read($1, null)', [WS])
  assert.ok((await mine(U.coach)).every((n) => n.read_at === null))
  const one = (await as(U.coach, "select id from public.notifications where kind = 'checkin_submitted'"))[0].id
  assert.equal((await as(U.coach, 'select public.mark_alerts_read($1, $2::uuid[]) n', [WS, [one]]))[0].n, 1)
  assert.equal((await as(U.coach, 'select public.mark_alerts_read($1, $2::uuid[]) n', [WS, [one]]))[0].n, 0)
  assert.equal((await as(U.coach, 'select checkin_id from public.review_queue($1, 50)', [WS])).length, before)
  const n = (await as(U.coach, 'select public.mark_alerts_read($1, null) n', [WS]))[0].n
  assert.ok(n >= 4)
  assert.ok((await mine(U.coach)).every((x) => x.read_at !== null))
})

test('muting stops new alerts of that kind only, for that person only', async () => {
  await as(U.coach, "select public.set_alert_mute($1, 'skip_requested', true)", [WS])
  await assert.rejects(as(U.coach, "select public.set_alert_mute($1, 'feedback_sent', true)", [WS]), /alert_kind_invalid/)
  await assert.rejects(as(U.c1, "select public.set_alert_mute($1, 'skip_requested', true)", [WS]), /alert_kind_invalid/)
  await su("insert into public.checkin_skip_requests (workspace_id, client_id, week_start, reason) values ($1,$2,$3,'busy')", [WS, C.c1, (await su("select (date_trunc('week', now())::date)::text d")).rows[0].d])
  assert.equal((await mine(U.coach)).filter((n) => n.kind === 'skip_requested').length, 1)
  assert.deepEqual(await as(U.coach, 'select kind from public.notification_mutes'), [{ kind: 'skip_requested' }])
  assert.equal((await as(U.c1, 'select kind from public.notification_mutes')).length, 0)
  await as(U.coach, "select public.set_alert_mute($1, 'skip_requested', false)", [WS])
  const ck = await checkin(C.c2, (await su("select (date_trunc('week', now())::date - 14)::text d")).rows[0].d)
  assert.ok((await mine(U.coach)).some((n) => n.event_key === `checkin:${ck}`))
})

test('erasing a client removes the alerts about them', async () => {
  const about = async () => (await su('select count(*)::int n from public.notifications where client_id = $1', [C.c2])).rows[0].n
  assert.ok((await about()) > 0)
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c2])
  await as(U.coach, "select public.erase_client($1, 'Vic Test')", [C.c2])
  assert.equal(await about(), 0)
})
