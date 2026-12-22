// The programme library against a real, disposable Postgres: every template saved, scheduled and assigned exactly
// as the dataset says, and everything that existed before left alone. Invented people only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { LIBRARY, TEMPLATES, templateProgramme } from '../../lib/app/library.ts'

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
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10) }
const monday = (iso) => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7))

const TIMED = TEMPLATES.find((t) => t.weeks > 2 && Object.values(t.prescriptions).some((p) => p.exercises.some((e) => e.unit === 'seconds')))
const U = {}, C = {}, added = []
let WS, WX, today, ids, plain
const save = (u, name, sessions, publish, plan = null, prog = null, ws = WS) =>
  as(u, 'select public.save_programme($1, $2, $3, $4::jsonb, $5, $6::jsonb) id', [ws, prog, name, JSON.stringify(sessions), publish, plan && JSON.stringify(plan)]).then((r) => r[0].id)
const assign = (client, version, starts, time = '07:00', u = U.coach) =>
  as(u, 'select public.assign_programme_from($1, $2, $3, $4) id', [client, version, starts, time]).then((r) => r[0].id)
const fromTemplate = (t) => { const p = templateProgramme(t, (c) => ids.get(c)); return save(U.coach, p.name, p.sessions, true, p.plan) }
const occurrences = async (client, from, to) => (await su('select session_id, original_date::text d from app.session_occurrences($1, $2, $3) order by 2', [client, from, to])).rows

before(async () => {
  for (const k of ['coach', 'other', 'c1', 'c2', 'c3']) { U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `pw-${k}@example.com`]) }
  WS = (await su("insert into public.workspaces (name) values ('Weeks Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Weeks Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const k of ['c1', 'c2', 'c3']) C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, await member(WS, U[k], 'client'), `Weeks ${k}`])).rows[0].id
  today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
  // The catalogue exercises the library uses, by their real catalogue ids. Removed again at the end.
  for (const [cid, x] of Object.entries(LIBRARY.exercise_index)) {
    const r = await su("insert into public.exercises (name, muscle_group, equipment, catalogue_id) values ($1, 'legs', 'other', $2) on conflict do nothing returning id", [x.name, cid])
    if (r.rows[0]) added.push(r.rows[0].id)
  }
  ids = new Map((await su('select catalogue_id, id from public.exercises where catalogue_id = any($1)', [Object.keys(LIBRARY.exercise_index)])).rows.map((r) => [r.catalogue_id, r.id]))
  plain = [{ name: 'Day 1', exercises: [{ exercise_id: ids.get('cm_2893c96500e7c5f5'), sets: 3, rep_low: 8, rep_high: 10 }] }, { name: 'Day 2', exercises: [{ exercise_id: ids.get('cm_2893c96500e7c5f5'), sets: 3, rep_low: 8, rep_high: 10 }] }]
})
after(() => pool.end())

test('all 63 exercises are matched by catalogue id', () => { assert.equal(ids.size, 63) })

test('all 14 templates save and assign: 332 dated sessions and 1,718 prescriptions, each number as in the dataset', async () => {
  let sessions = 0, slots = 0
  const start = addDays(monday(today), 7)
  for (const t of TEMPLATES) {
    const vid = await fromTemplate(t)
    // Read back what a client's screen reads: each scheduled day with that week's numbers.
    const rows = (await su(`select d.week, d.day, d.phase, s.name, x.position, e.catalogue_id, x.unit, x.per_side, x.mode, x.note, x.effort_kind, x.rx -> (d.rx - 1) rx
      from public.programme_days d join public.programme_sessions s on s.id = d.session_id join public.session_exercises x on x.session_id = s.id join public.exercises e on e.id = x.exercise_id
      where d.version_id = $1 order by d.week, d.day, x.position`, [vid])).rows
    const want = t.calendar.flatMap((w) => w.schedule.flatMap((d) => t.prescriptions[d.prescription].exercises.map((e) => ({
      week: w.week, day: d.day, phase: w.phase, name: t.prescriptions[d.prescription].name, position: e.order, catalogue_id: e.exercise_id, unit: e.unit, per_side: e.per_side, mode: e.effort_mode,
      note: e.override ?? null, effort_kind: e.rir === undefined ? null : 'rir', rx: { sets: e.sets, low: e.minimum, high: e.maximum, rest: e.rest_seconds, effort: e.rir ?? null } }))))
    assert.deepEqual(rows, want, t.name)
    slots += rows.length
    await assign(C.c1, vid, start)
    const got = await (async () => { const out = []; for (let w = 0; w < t.weeks; w += 4) out.push(...await occurrences(C.c1, addDays(start, 7 * w), addDays(start, 7 * w + 27))); return out })()
    assert.deepEqual(got.map((g) => g.d), t.calendar.flatMap((w) => w.schedule.map((d) => addDays(start, 7 * (w.week - 1) + d.day - 1))).sort(), `${t.name} calendar`)
    sessions += got.length
    assert.equal((await occurrences(C.c1, addDays(start, 7 * t.weeks), addDays(start, 7 * t.weeks + 30))).length, 0, `${t.name} stops after its last week`)
  }
  assert.deepEqual([sessions, slots], [332, 1718])
})

test('alternating sessions keep their order, and a midweek start keeps the spacing', async () => {
  const t = TEMPLATES.find((x) => x.template_key.endsWith('barbell-ab'))
  const start = addDays(monday(today), 9) // a Wednesday
  const vid = await fromTemplate(t)
  await assign(C.c2, vid, start)
  const names = new Map((await su('select id, name from public.programme_sessions where version_id = $1', [vid])).rows.map((r) => [r.id, r.name]))
  const got = await occurrences(C.c2, start, addDays(start, 13))
  const [a, b] = t.sessions.map((s) => s.name)
  assert.deepEqual(got.map((g) => [g.d, names.get(g.session_id)]), [[0, a], [2, b], [4, a], [7, b], [9, a], [11, b]].map(([n, s]) => [addDays(start, n), s]))
})

test('programmes without a schedule save, assign and duplicate as before', async () => {
  // The old five-argument call still works, so the app version already running keeps working.
  const vid = (await as(U.coach, 'select public.save_programme($1, null, $2, $3::jsonb, true) id', [WS, 'Plain', JSON.stringify(plain)]))[0].id
  const v = (await su('select weeks, template_key, customised from public.programme_versions where id = $1', [vid])).rows[0]
  assert.deepEqual(v, { weeks: null, template_key: null, customised: false })
  await as(U.coach, 'select public.assign_programme($1, $2, $3)', [C.c3, vid, today])
  assert.equal((await occurrences(C.c3, today, addDays(today, 28))).length, 0)
})

test('assigning a template keeps earlier assignments, workouts and past calendar days', async () => {
  const before = (await su("select a.id, a.version_id from public.programme_assignments a where a.client_id = $1 and a.ends_on is null", [C.c3])).rows[0]
  const s = (await su('select id from public.programme_sessions where version_id = $1 order by position', [before.version_id])).rows
  await as(U.c3, 'select public.log_workout_timed($1, $2, $3, $4, $5::jsonb, null)', [WS, id(), s[0].id, today, JSON.stringify([{ exercise_id: ids.get('cm_2893c96500e7c5f5'), set_number: 1, kg: 100, reps: 8 }])], 'aal1')
  const dow = ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
  await as(U.coach, 'select public.set_training_schedule($1, $2, $3::jsonb)', [C.c3, today, JSON.stringify([{ session: s[0].id, weekday: dow, time: '06:30' }])])
  await assign(C.c3, await fromTemplate(TEMPLATES[0]), addDays(today, 3), '18:15')
  const old = (await su('select ends_on::text e from public.programme_assignments where id = $1', [before.id])).rows[0]
  assert.equal(old.e, addDays(today, 2))
  assert.equal((await su('select count(*)::int n from public.workout_logs w join public.set_logs l on l.workout_id = w.id where w.client_id = $1 and w.version_id = $2 and l.kg = 100', [C.c3, before.version_id])).rows[0].n, 1)
  const occ = await occurrences(C.c3, today, addDays(today, 9))
  assert.equal(occ[0].d, today) // the day already planned under the old programme stays
  assert.equal(occ.filter((o) => o.d === addDays(today, 7)).length <= 1, true)
  assert.equal((await su("select distinct local_time::text t from public.session_rules r where r.client_id = $1 and r.valid_from >= $2", [C.c3, addDays(today, 3)])).rows.map((r) => r.t).join(), '18:15:00')
})

test('replacing a programme on its first day leaves only the new plan', async () => {
  await assign(C.c2, await fromTemplate(TEMPLATES[1]), today)
  const second = await fromTemplate(TIMED)
  await assign(C.c2, second, today)
  const occ = (await su('select distinct ps.version_id from app.session_occurrences($1, $2, $3) o join public.programme_sessions ps on ps.id = o.session_id', [C.c2, today, addDays(today, 40)])).rows
  assert.deepEqual(occ.map((o) => o.version_id), [second])
})

test('a timed set keeps its seconds and never counts as reps', async () => {
  const a = (await su('select version_id, starts_on::text s from public.programme_assignments where client_id = $1 and ends_on is null', [C.c2])).rows[0]
  const x = (await su(`select x.exercise_id, x.session_id from public.session_exercises x join public.programme_sessions s on s.id = x.session_id where s.version_id = $1 and x.unit = 'seconds' limit 1`, [a.version_id])).rows[0]
  assert.ok(x, 'the template has a timed exercise')
  const req = id(), sets = JSON.stringify([{ exercise_id: x.exercise_id, set_number: 1, kg: 0, reps: 0, seconds: 40 }])
  const w = (await as(U.c2, 'select public.log_workout_timed($1, $2, $3, $4, $5::jsonb, null) id', [WS, req, x.session_id, today, sets], 'aal1'))[0].id
  assert.equal((await as(U.c2, 'select public.log_workout_timed($1, $2, $3, $4, $5::jsonb, null) id', [WS, req, x.session_id, today, sets], 'aal1'))[0].id, w)
  assert.deepEqual((await su('select reps, seconds from public.set_logs where workout_id = $1', [w])).rows, [{ reps: 0, seconds: 40 }])
  await assert.rejects(as(U.c2, 'select public.log_workout_timed($1, $2, $3, $4, $5::jsonb, null)', [WS, id(), x.session_id, today, JSON.stringify([{ exercise_id: x.exercise_id, set_number: 1, kg: 0, reps: 0, seconds: 99999 }])], 'aal1'))
  const exp = (await su('select app.client_export($1) e', [C.c2])).rows[0].e
  assert.equal(exp.timed_sets[0].seconds, 40)
})

test('a published schedule cannot change; editing makes a new version and the client keeps theirs', async () => {
  const a = (await su('select version_id from public.programme_assignments where client_id = $1 and ends_on is null', [C.c2])).rows[0].version_id
  await assert.rejects(as(U.coach, 'delete from public.programme_days where version_id = $1', [a]), /version_published/)
  await assert.rejects(as(U.coach, 'update public.programme_versions set weeks = 2 where id = $1', [a]), /version_published/)
  const pid = (await su('select programme_id from public.programme_versions where id = $1', [a])).rows[0].programme_id
  const n = (await su('select count(*)::int n from public.programme_days where version_id = $1', [a])).rows[0].n
  const p = templateProgramme(TIMED, (c) => ids.get(c))
  p.plan.weeks = p.plan.weeks.slice(0, 2)
  const v2 = await save(U.coach, p.name, p.sessions, false, { ...p.plan, customised: true }, pid)
  const v2b = await save(U.coach, p.name, p.sessions, true, { ...p.plan, customised: true }, pid)
  assert.equal(v2b, v2) // the draft is replaced in place
  assert.deepEqual((await su('select version, weeks, customised from public.programme_versions where id = $1', [v2])).rows[0], { version: 2, weeks: 2, customised: true })
  assert.equal((await su('select count(*)::int n from public.programme_days where version_id = $1', [a])).rows[0].n, n)
  assert.equal((await su('select version_id from public.programme_assignments where client_id = $1 and ends_on is null', [C.c2])).rows[0].version_id, a)
})

test('a duplicate carries the whole schedule and weekly numbers', async () => {
  const v = await fromTemplate(TEMPLATES[4])
  const pid = (await su('select programme_id from public.programme_versions where id = $1', [v])).rows[0].programme_id
  const copy = (await as(U.coach, 'select public.duplicate_programme($1, $2) id', [WS, pid]))[0].id
  const shape = (where) => su(`select d.week, d.day, d.phase, d.rx, s.position, s.name, x.exercise_id, x.unit, x.per_side, x.mode, x.note, x.rx as all_rx, v.weeks, v.progression, v.template_key
    from public.programme_versions v join public.programme_days d on d.version_id = v.id join public.programme_sessions s on s.id = d.session_id join public.session_exercises x on x.session_id = s.id
    where v.programme_id = $1 order by d.week, d.day, x.position`, [where]).then((r) => r.rows)
  assert.deepEqual(await shape(copy), await shape(pid))
  assert.equal((await su('select published_at from public.programme_versions where programme_id = $1', [copy])).rows[0].published_at, null)
})

test('bad schedules are refused and nothing is left behind', async () => {
  const count = async () => (await su('select count(*)::int n from public.programmes where workspace_id = $1', [WS])).rows[0].n
  const n = await count()
  const p = templateProgramme(TEMPLATES[0], (c) => ids.get(c))
  const go = (f) => { const q = structuredClone(p); f(q); return save(U.coach, 'Bad', q.sessions, true, q.plan) }
  await assert.rejects(go((q) => { q.plan.weeks[0].days = [] }), /weeks_invalid/)
  await assert.rejects(go((q) => { q.plan.weeks[0].days[0].session = 9 }), /weeks_invalid/)
  await assert.rejects(go((q) => { q.plan.weeks[0].days[0].rx = 40 }), /weeks_invalid/)
  await assert.rejects(go((q) => { q.plan.weeks[0].days[1].day = q.plan.weeks[0].days[0].day }), /duplicate key/)
  await assert.rejects(go((q) => { q.plan.weeks[0].phase = 'peak' }), /check constraint/)
  await assert.rejects(go((q) => { q.sessions[0].exercises[1].rx.pop() }), /weeks_invalid/)
  await assert.rejects(go((q) => { q.sessions[0].exercises[0].rx[0].low = 99 }), /session_exercises_rx/)
  await assert.rejects(go((q) => { q.sessions[0].exercises[0].rx[0].sets = 'x' }), /session_exercises_rx/)
  await assert.rejects(go((q) => { q.plan.weeks = null }), /weeks_invalid/)
  await assert.rejects(save(U.coach, 'Long reps', [{ name: 'A', exercises: [{ ...plain[0].exercises[0], rep_high: 300 }] }], false), /session_exercises_amount/)
  assert.equal(await count(), n)
})

test('only the owner assigns, only the assigned client reads the schedule', async () => {
  const mine = (await su('select version_id from public.programme_assignments where client_id = $1 and ends_on is null', [C.c2])).rows[0].version_id
  assert.ok((await as(U.c2, 'select 1 from public.programme_days where version_id = $1', [mine], 'aal1')).length)
  const other = await fromTemplate(TEMPLATES[3])
  assert.equal((await as(U.c2, 'select 1 from public.programme_days where version_id = $1', [other], 'aal1')).length, 0)
  assert.equal((await as(U.other, 'select 1 from public.programme_days where workspace_id = $1', [WS])).length, 0)
  await assert.rejects(assign(C.c1, other, today, '07:00', U.other), /forbidden/)
  await assert.rejects(assign(C.c1, other, today, '07:00', U.c1), /forbidden/)
  await assert.rejects(assign(C.c1, other, addDays(today, -30)), /start_invalid/)
  const draft = await save(U.coach, 'Draft', plain, false)
  await assert.rejects(assign(C.c1, draft, today), /version_not_published/)
  const theirs = await save(U.other, 'Theirs', plain, true, null, null, WX)
  await assert.rejects(assign(C.c1, theirs, today), /not_found/)
  const c = await pool.connect()
  try { await c.query('begin'); await c.query('set local role anon'); await assert.rejects(c.query('select * from public.programme_days'), /permission denied/) } finally { await c.query('rollback'); c.release() }
})

test('the weekly summary counts scheduled days, repeats included, and stops when the programme ends', async () => {
  // Backdated through SQL: an 8-week A/B/A programme that began six Mondays ago.
  const t = TEMPLATES.find((x) => x.template_key.endsWith('barbell-ab')), v = await fromTemplate(t)
  await su('delete from public.session_rules where client_id = $1', [C.c1]); await su('delete from public.programme_assignments where client_id = $1', [C.c1])
  const start = addDays(monday(today), -9 * 7)
  await su('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1, $2, $3, $4)', [WS, C.c1, v, start])
  const s = (await su('select id from public.programme_sessions where version_id = $1 order by position', [v])).rows
  for (const [n, k] of [[0, 0], [2, 1], [4, 0]]) await su('insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, client_request_id) values ($1, $2, $3, $4, $5, $6)', [WS, C.c1, v, s[k].id, addDays(start, n), id()])
  const r = (await as(U.coach, 'select week_start::text w, planned, completed, rate_pct from public.training_weekly($1, $2, $3)', [C.c1, start, monday(today)]))
  assert.deepEqual(r[0], { w: start, planned: 3, completed: 3, rate_pct: 100 })
  assert.deepEqual([r[1].planned, r[1].completed, r[1].rate_pct], [3, 0, 0])
  assert.deepEqual([r[9].planned, r[9].rate_pct], [null, null])
})
