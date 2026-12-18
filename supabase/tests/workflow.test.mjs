// Pilot workflow tests (P05) against a real, disposable Postgres.
// Run: npm run db:test. Every name, email and value here is invented; no real health values.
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

// One statement as a signed-in user, in its own transaction (a separate session per call).
async function as(user, sql, params = [], aal = 'aal2') {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal })])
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
const denied = (p, re = /permission denied|forbidden|row-level security/) => assert.rejects(p, re)

const U = {}, C = {}
let WS, WX, today, wk // wk = Monday two weeks before this week (a complete past week)
const d = (offset) => addDays(wk, offset)
function addDays(iso, n) {
  const [y, m, dd] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, dd) + n * 86400000).toISOString().slice(0, 10)
}
const save = (user, metric, date, value, expected = null) =>
  as(user, 'select * from public.save_metric($1, $2, $3::date, $4, $5)', [WS, metric, date, value, expected])

before(async () => {
  for (const k of ['coach', 'otherCoach', 'c1', 'c2', 'c3', 'joiner']) {
    U[k] = id()
    await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `wf-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Workflow Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Other Coaching') returning id")).rows[0].id
  for (const w of [WS, WX])
    await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) =>
    (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner')
  await member(WX, U.otherCoach, 'owner')
  for (const [k, name] of [['c1', 'Avery Test'], ['c2', 'Blake Test'], ['c3', 'Casey Test']]) {
    const mid = await member(WS, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, mid, name])).rows[0].id
  }
  today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
  const [y, m, dd] = today.split('-').map(Number)
  const dow = (new Date(Date.UTC(y, m - 1, dd)).getUTCDay() + 6) % 7
  wk = addDays(today, -dow - 14)
})
after(() => pool.end())

// ---------- daily metrics ----------
test('editing a previous day, stale versions, retries and clearing', async () => {
  const y = addDays(today, -1)
  assert.deepEqual((await save(U.c1, 'energy', y, 3))[0], { outcome: 'saved', version: 1 })
  // The same value sent again (an offline retry) changes nothing.
  assert.deepEqual((await save(U.c1, 'energy', y, 3))[0], { outcome: 'unchanged', version: 1 })
  // Editing needs the version the screen showed.
  assert.deepEqual((await save(U.c1, 'energy', y, 4, 1))[0], { outcome: 'saved', version: 2 })
  await assert.rejects(save(U.c1, 'energy', y, 5, 1), /conflict/)
  await assert.rejects(save(U.c1, 'energy', y, 5, null), /conflict/)
  // A second screen that thought the day was empty cannot overwrite it either.
  await assert.rejects(save(U.c1, 'hunger', y, 2, 7), /conflict/)
  // Clearing returns the day to missing, which is not zero.
  assert.equal((await save(U.c1, 'energy', y, null, 2))[0].outcome, 'cleared')
  assert.equal((await su("select count(*)::int n from public.metric_observations where client_id = $1 and metric_key = 'energy' and local_date = $2", [C.c1, y])).rows[0].n, 0)
  assert.equal((await save(U.c1, 'energy', y, null, null))[0].outcome, 'cleared')
})

test('two clients saving at the same moment each get only their own record', async () => {
  const day = addDays(today, -2)
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) =>
    save(i % 2 ? U.c1 : U.c2, 'steps', day, 5000 + (i % 2), null).then((r) => r[0].outcome, (e) => e.message)))
  // The first write for each client saves; identical retries are 'unchanged'.
  assert.ok(results.every((o) => o === 'saved' || o === 'unchanged'), results.join(','))
  const r = (await su("select client_id, value from public.metric_observations where local_date = $1 and metric_key = 'steps' and client_id = any($2) order by value", [day, [C.c1, C.c2]])).rows
  assert.deepEqual(r.map((x) => [x.client_id, +x.value]), [[C.c2, 5000], [C.c1, 5001]])
})

test('two clients submitting weekly check-ins concurrently', async () => {
  const lastWeek = addDays(wk, 7)
  const q = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  const opts = (await su('select distinct on (question_key) question_key, key from public.questionnaire_options where questionnaire_id = $1 order by question_key, position', [q])).rows
  const answers = Object.fromEntries(opts.map((o) => [o.question_key, o.key]))
  const [a, b] = await Promise.all([U.c1, U.c2].map((u) => as(u, 'select public.submit_weekly_checkin($1, $2, $3) id', [WS, lastWeek, answers])))
  assert.notEqual(a[0].id, b[0].id)
  await assert.rejects(as(U.c1, 'select public.submit_weekly_checkin($1, $2, $3)', [WS, lastWeek, answers]), /already_submitted/)
  const queue = await as(U.coach, 'select * from public.review_queue($1, 10)', [WS])
  assert.deepEqual(new Set(queue.map((r) => r.client_id)), new Set([C.c1, C.c2]))
  // Clients never see the coach's queue.
  assert.equal((await as(U.c1, 'select * from public.review_queue($1, 10)', [WS])).length, 0)
})

// ---------- weight is opt-in ----------
test('weight starts switched off for a new client and the choice is recorded', async () => {
  const raw = (await as(U.coach, 'select token from public.create_invitation($1, $2)', [WS, 'wf-joiner@example.com']))[0].token
  const cid = (await as(U.joiner, "select public.redeem_invitation($1, 'Drew Test', true, 'pilot-2026-12') id", [raw]))[0].id
  const s = (await su("select enabled from public.client_metric_settings where client_id = $1 and metric_key = 'weight'", [cid])).rows[0]
  assert.equal(s.enabled, false)
  await assert.rejects(as(U.joiner, "select * from public.save_metric($1, 'weight', app.local_today($1), 70.5, null)", [WS]), /metric_disabled/)
  await as(U.joiner, "select public.set_metric_enabled($1, 'weight', true, 'pilot-2026-12')", [WS])
  assert.equal((await as(U.joiner, "select * from public.save_metric($1, 'weight', app.local_today($1), 70.5, null)", [WS]))[0].outcome, 'saved')
  await as(U.joiner, "select public.set_metric_enabled($1, 'weight', false, 'pilot-2026-12')", [WS])
  const ev = (await su("select granted from public.consent_events where client_id = $1 and purpose = 'track_weight' order by id", [cid])).rows
  assert.deepEqual(ev.map((e) => e.granted), [true, false])
  // Clients cannot write settings directly any more.
  await denied(as(U.joiner, "update public.client_metric_settings set enabled = true where client_id = $1", [cid]))
})

// ---------- targets ----------
test('targets are effective-dated, keep history and never apply to weight', async () => {
  await as(U.coach, "select public.set_target($1, 'steps', 8000, $2::date)", [C.c3, addDays(today, -3)])
  await as(U.coach, "select public.set_target($1, 'steps', 10000, $2::date)", [C.c3, addDays(today, -1)])
  const t = (await su("select target::int, starts_on::text, ends_on::text from public.client_targets where client_id = $1 order by starts_on", [C.c3])).rows
  assert.deepEqual(t, [
    { target: 8000, starts_on: addDays(today, -3), ends_on: addDays(today, -2) },
    { target: 10000, starts_on: addDays(today, -1), ends_on: null },
  ])
  await assert.rejects(as(U.coach, "select public.set_target($1, 'weight', 70, $2::date)", [C.c3, today]), /metric_invalid/)
  await denied(as(U.c3, "select public.set_target($1, 'steps', 1, $2::date)", [C.c3, today]))
  await denied(as(U.otherCoach, "select public.set_target($1, 'steps', 1, $2::date)", [C.c3, today]))
})

// ---------- hand-calculated weekly fixtures ----------
test('weekly metric summary matches hand-calculated values', async () => {
  // Week wk for client c2: steps Mon 8000, Tue 0 (measured zero), Thu 10000, other days missing.
  // Target 7000 from Wed. Expected: 3 days recorded, mean (8000+0+10000)/3 = 6000,
  // days on target = Thu only (Mon was before the target existed, Tue is below) = 1.
  for (const [off, v] of [[0, 8000], [1, 0], [3, 10000]])
    await su("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps',$3,$4)", [WS, C.c2, d(off), v])
  const coachMid = (await su("select id from public.memberships where workspace_id = $1 and role = 'owner'", [WS])).rows[0].id
  await su("insert into public.client_targets (workspace_id, client_id, metric_key, target, starts_on, set_by) values ($1,$2,'steps',7000,$3,$4)", [WS, C.c2, d(2), coachMid])
  // Sleep: 7.5 and 6.5 -> mean 7.00 over 2 days.
  for (const [off, v] of [[5, 7.5], [6, 6.5]])
    await su("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'sleep_hours',$3,$4)", [WS, C.c2, d(off), v])

  const rows = await as(U.coach, 'select * from public.metric_weekly($1, $2::date, $2::date)', [C.c2, wk])
  const steps = rows.find((r) => r.metric_key === 'steps')
  assert.equal(steps.days_recorded, 3)
  assert.equal(+steps.mean, 6000)
  assert.equal(+steps.min_value, 0)
  assert.equal(+steps.target, 7000)
  assert.equal(steps.days_on_target, 1)
  const sleep = rows.find((r) => r.metric_key === 'sleep_hours')
  assert.equal(sleep.days_recorded, 2)
  assert.equal(+sleep.mean, 7)
  const energy = rows.find((r) => r.metric_key === 'energy')
  assert.equal(energy.days_recorded, 0)
  assert.equal(energy.mean, null) // missing, not zero

  // The client sees the same numbers; another coach sees nothing; ranges are bounded.
  assert.deepEqual(await as(U.c2, 'select * from public.metric_weekly($1, $2::date, $2::date)', [C.c2, wk]), rows)
  assert.equal((await as(U.otherCoach, 'select * from public.metric_weekly($1, $2::date, $2::date)', [C.c2, wk])).length, 0)
  assert.equal((await as(U.c1, 'select * from public.metric_weekly($1, $2::date, $2::date)', [C.c2, wk])).length, 0)
  assert.equal((await as(U.coach, "select * from public.metric_weekly($1, $2::date, $2::date + 7 * 30)", [C.c2, wk])).length, 0)
})

test('weekly training rate uses the whole-week denominator', async () => {
  // A published 3-session programme assigned to c3 from wk (Monday). This week is a part week.
  const v = await as(U.coach, `select public.save_programme($1, null, 'Three day', $2::jsonb, true) id`, [WS, JSON.stringify(
    ['A', 'B', 'C'].map((n) => ({ name: 'Day ' + n, exercises: [{ exercise_id: null, sets: 3, rep_low: 8, rep_high: 10, start_kg: null }] })))
  ]).catch((e) => e)
  // exercise ids must exist: build properly.
  assert.ok(v instanceof Error)
  const ex = (await su('select id from public.exercises order by name limit 1')).rows[0].id
  const sessions = ['A', 'B', 'C'].map((n) => ({ name: 'Day ' + n, exercises: [{ exercise_id: ex, sets: 3, rep_low: 8, rep_high: 10, start_kg: 20 }] }))
  const vid = (await as(U.coach, 'select public.save_programme($1, null, $2, $3::jsonb, true) id', [WS, 'Three day', JSON.stringify(sessions)]))[0].id
  const sess = (await su('select id from public.programme_sessions where version_id = $1 order by position', [vid])).rows.map((r) => r.id)
  await su('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1,$2,$3,$4)', [WS, C.c3, vid, wk])
  // Week wk: A, B, then A again -> 2 distinct of 3 planned = 67%.
  // Week wk+7: A, B, C, C -> 3 of 3 = 100%.
  const log = (session, date) => su('insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, client_request_id) values ($1,$2,$3,$4,$5,$6)', [WS, C.c3, vid, session, date, id()])
  for (const [s, off] of [[0, 0], [1, 2], [0, 4], [0, 7], [1, 9], [2, 11], [2, 12]]) await log(sess[s], d(off))
  const r = await as(U.coach, 'select week_start::text, planned, completed, rate_pct from public.training_weekly($1, $2::date, $3::date)', [C.c3, addDays(wk, -7), addDays(wk, 7)])
  assert.deepEqual(r, [
    { week_start: addDays(wk, -7), planned: null, completed: 0, rate_pct: null }, // nothing assigned: not held against the client
    { week_start: wk, planned: 3, completed: 2, rate_pct: 67 },
    { week_start: addDays(wk, 7), planned: 3, completed: 3, rate_pct: 100 },
  ])
  assert.equal((await as(U.otherCoach, 'select * from public.training_weekly($1, $2::date, $2::date)', [C.c3, wk])).length, 0)
})

// ---------- programmes ----------
test('saving a published programme creates a new version and leaves the old one untouched', async () => {
  const ex = (await su('select id from public.exercises order by name limit 2')).rows.map((r) => r.id)
  const one = [{ name: 'Full body', exercises: [{ exercise_id: ex[0], sets: 3, rep_low: 5, rep_high: 8, start_kg: 40 }] }]
  const v1 = (await as(U.coach, 'select public.save_programme($1, null, $2, $3::jsonb, true) id', [WS, 'Strength', JSON.stringify(one)]))[0].id
  const pid = (await su('select programme_id from public.programme_versions where id = $1', [v1])).rows[0].programme_id
  const two = [{ name: 'Full body', exercises: [{ exercise_id: ex[1], sets: 4, rep_low: 6, rep_high: 8, start_kg: null }] }]
  // Save a draft twice (replaces itself), then publish.
  const d1 = (await as(U.coach, 'select public.save_programme($1, $2, $3, $4::jsonb, false) id', [WS, pid, 'Strength', JSON.stringify(two)]))[0].id
  const d2 = (await as(U.coach, 'select public.save_programme($1, $2, $3, $4::jsonb, true) id', [WS, pid, 'Strength', JSON.stringify(two)]))[0].id
  assert.equal(d1, d2)
  const versions = (await su('select version, published_at is not null pub from public.programme_versions where programme_id = $1 order by version', [pid])).rows
  assert.deepEqual(versions, [{ version: 1, pub: true }, { version: 2, pub: true }])
  const v1ex = (await su('select x.exercise_id, x.sets from public.session_exercises x join public.programme_sessions s on s.id = x.session_id where s.version_id = $1', [v1])).rows
  assert.deepEqual(v1ex, [{ exercise_id: ex[0], sets: 3 }])
  await denied(as(U.c1, 'select public.save_programme($1, null, $2, $3::jsonb, true)', [WS, 'Nope', JSON.stringify(one)]))
  await denied(as(U.otherCoach, 'select public.save_programme($1, $2, $3, $4::jsonb, true)', [WS, pid, 'Taken', JSON.stringify(one)]))
})

// ---------- workouts ----------
test('an offline retry of the same workout, sent twice at once, is stored once', async () => {
  const ex = (await su('select id from public.exercises order by name limit 1')).rows[0].id
  const vid = (await as(U.coach, 'select public.save_programme($1, null, $2, $3::jsonb, true) id', [WS, 'Retry test',
    JSON.stringify([{ name: 'Only day', exercises: [{ exercise_id: ex, sets: 2, rep_low: 8, rep_high: 8, start_kg: 10 }] }])]))[0].id
  await as(U.coach, 'select public.assign_programme($1, $2, $3::date)', [C.c1, vid, addDays(today, -1)])
  const session = (await su('select id from public.programme_sessions where version_id = $1', [vid])).rows[0].id
  const req = id()
  const sets = JSON.stringify([{ exercise_id: ex, set_number: 1, kg: 10, reps: 8 }, { exercise_id: ex, set_number: 2, kg: 10, reps: 7 }])
  const call = () => as(U.c1, 'select public.log_workout($1, $2, $3, app.local_today($1), $4::jsonb) id', [WS, req, session, sets]).then((r) => r[0].id, (e) => e.message)
  const out = await Promise.all([call(), call(), call()])
  const ok = out.filter((o) => /^[0-9a-f-]{36}$/.test(o))
  assert.ok(ok.length >= 1, out.join(','))
  assert.equal(new Set(ok).size, 1)
  assert.equal((await su('select count(*)::int n from public.workout_logs where client_request_id = $1', [req])).rows[0].n, 1)
  assert.equal((await su('select count(*)::int n from public.set_logs where workout_id = $1', [ok[0]])).rows[0].n, 2)
})

// ---------- archiving and the client list ----------
test('archived clients keep their history, cannot add to it, and can be restored', async () => {
  await as(U.coach, 'select public.set_client_archived($1, true)', [C.c3])
  await denied(as(U.c3, "select * from public.save_metric($1, 'steps', app.local_today($1), 100, null)", [WS]))
  assert.ok((await as(U.c3, 'select * from public.client_targets')).length >= 1)
  const active = await as(U.coach, 'select display_name from public.coach_client_list($1, false, null, null, 50)', [WS])
  assert.ok(!active.some((r) => r.display_name === 'Casey Test'))
  const all = await as(U.coach, 'select display_name, archived_at from public.coach_client_list($1, true, null, null, 50)', [WS])
  assert.ok(all.find((r) => r.display_name === 'Casey Test').archived_at)
  await as(U.coach, 'select public.set_client_archived($1, false)', [C.c3])
  assert.equal((await as(U.c3, "select * from public.save_metric($1, 'steps', app.local_today($1), 100, null)", [WS]))[0].outcome, 'saved')
  await denied(as(U.otherCoach, 'select public.set_client_archived($1, true)', [C.c1]))
})

test('client list pages by name, is capped, and shows nothing to other coaches or clients', async () => {
  const p1 = await as(U.coach, 'select client_id, display_name from public.coach_client_list($1, true, null, null, 2)', [WS])
  assert.equal(p1.length, 2)
  const last = p1[p1.length - 1]
  const p2 = await as(U.coach, 'select client_id, display_name from public.coach_client_list($1, true, $2, $3, 2)', [WS, last.display_name, last.client_id])
  assert.ok(p2.length >= 1)
  assert.ok(!p2.some((r) => p1.some((q) => q.client_id === r.client_id)))
  const names = [...p1, ...p2].map((r) => r.display_name)
  assert.deepEqual(names, [...names].sort())
  const avery = (await as(U.coach, 'select * from public.coach_client_list($1, false, null, null, 1000)', [WS])).find((r) => r.display_name === 'Avery Test')
  assert.equal(avery.awaiting_review, 1)
  assert.ok(avery.days_logged_7 >= 1)
  assert.equal((await as(U.otherCoach, 'select * from public.coach_client_list($1, true, null, null, 50)', [WS])).length, 0)
  assert.equal((await as(U.c1, 'select * from public.coach_client_list($1, true, null, null, 50)', [WS])).length, 0)
  // Without a second factor the coach gets nothing either.
  assert.equal((await as(U.coach, 'select * from public.coach_client_list($1, true, null, null, 50)', [WS], 'aal1')).length, 0)
})
