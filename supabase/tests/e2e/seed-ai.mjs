// TEST ONLY. Invented training history for the AI-assisted coaching browser test (run-ai.mjs), after reset.sh.
// Avery: a two-session programme for ten weeks. Everything logged until two weeks ago, then one session of four
// (an adherence drop); back squat flat at 100 kg × 5 (a possible plateau); bench press rising (progressing); a
// check-in for last week. Blake: joined six weeks ago and has sent no check-ins (overdue). No AI switched on here.
import fs from 'node:fs'
import pg from 'pg'

const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const q = (s, p) => db.query(s, p).then((r) => r.rows)
const { ws } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const addDays = (s, n) => new Date(Date.parse(s + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const isoDow = (s) => ((new Date(s + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1
const today = (await q('select app.local_today($1)::text t', [ws]))[0].t
const owner = (await q("select id from public.memberships where workspace_id = $1 and role = 'owner'", [ws]))[0].id
const client = async (name) => (await q('select id, membership_id from public.client_profiles where workspace_id = $1 and display_name = $2', [ws, name]))[0]
const avery = await client('Avery Example'), blake = await client('Blake Example')
await q("update public.client_profiles set created_at = now() - interval '80 days' where id = $1", [avery.id])
await q("update public.client_profiles set created_at = now() - interval '42 days' where id = $1", [blake.id])
await q("update public.memberships set created_at = now() - interval '80 days' where id = $1", [avery.membership_id]).catch(() => null)

const ex = async (name) => (await q('select id from public.exercises where workspace_id is null and name = $1 and archived_at is null limit 1', [name]))[0].id
const squat = await ex('Back squat'), bench = await ex('Bench press')
const start = addDays(today, -70)
const prog = (await q("insert into public.programmes (workspace_id, name, created_at) values ($1, 'Strength block', now() - interval '75 days') returning id", [ws]))[0].id
const ver = (await q('insert into public.programme_versions (workspace_id, programme_id, version) values ($1, $2, 1) returning id', [ws, prog]))[0].id
const sess = async (pos, name, exId, lo, hi, kg) => {
  const s = (await q('insert into public.programme_sessions (workspace_id, version_id, position, name) values ($1, $2, $3, $4) returning id', [ws, ver, pos, name]))[0].id
  await q("insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg, load_unit, effort_kind, effort, rest_seconds, alternatives) values ($1, $2, 1, $3, 3, $4, $5, $6, 'kg', 'rpe', 8, 150, '{}')", [ws, s, exId, lo, hi, kg])
  return s
}
const lower = await sess(1, 'Lower A', squat, 4, 6, 100), upper = await sess(2, 'Upper A', bench, 8, 10, 60)
await q('update public.programme_versions set published_at = now() - interval \'75 days\' where id = $1', [ver])
const asg = (await q('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1, $2, $3, $4) returning id', [ws, avery.id, ver, start]))[0].id
// The two training days are counted from today, not fixed to Monday and Thursday: yesterday's session is still in its
// grace period and isn't judged yet, so a fixed weekday made the adherence drop vanish on some days of the week.
const LOWER = isoDow(today), UPPER = isoDow(addDays(today, 3))
for (const [s, wd] of [[lower, LOWER], [upper, UPPER]])
  await q("insert into public.session_rules (workspace_id, client_id, assignment_id, session_id, weekday, local_time, time_zone, valid_from, created_by) values ($1, $2, $3, $4, $5, '18:00', 'Europe/London', $6, $7)", [ws, avery.id, asg, s, wd, start, owner])

let benchKg = 60, n = 0, recent = 0
for (let d = start; d < today; d = addDays(d, 1)) {
  const wd = isoDow(d)
  if (wd !== LOWER && wd !== UPPER) continue
  if (d >= addDays(today, -14)) { if (recent++ > 0) continue } // only the first planned session of the last 14 days
  const s = wd === LOWER ? lower : upper
  const w = (await q("insert into public.workout_logs (workspace_id, client_id, version_id, session_id, local_date, started_at, completed_at, client_request_id) values ($1, $2, $3, $4, $5, ($5::date + time '18:00') at time zone 'Europe/London', ($5::date + time '18:55') at time zone 'Europe/London', gen_random_uuid()) returning id", [ws, avery.id, ver, s, d]))[0].id
  const [exId, kg, reps] = wd === LOWER ? [squat, 100, 5] : [bench, (benchKg += 1.25), 8]
  for (let i = 1; i <= 3; i++) await q('insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps, warmup) values ($1, $2, $3, $4, $5, $6, false)', [ws, w, exId, i, kg, reps])
  await q('insert into public.set_logs (workspace_id, workout_id, exercise_id, set_number, kg, reps, warmup) values ($1, $2, $3, 4, 40, 10, true)', [ws, w, exId]) // a warm-up, ignored
  n++
}

// Avery's check-in for last week, as Avery.
const dow = isoDow(today) - 1, lastWeek = addDays(today, -dow - 7)
const qn = (await q("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1"))[0].id
const opts = await q('select distinct on (question_key) question_key, key from public.questionnaire_options where questionnaire_id = $1 order by question_key, position desc', [qn])
const user = (await q('select user_id from public.memberships where id = $1', [avery.membership_id]))[0].user_id
const c = await db.connect()
try {
  await c.query('begin'); await c.query('set local role authenticated')
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal: 'aal1' })])
  await c.query('select public.submit_weekly_checkin($1, $2, $3)', [ws, lastWeek, Object.fromEntries(opts.map((o) => [o.question_key, o.key]))])
  await c.query('commit')
} finally { c.release() }
console.log(`seeded AI history: ${n} workouts for Avery, check-in for week of ${lastWeek}`)
await db.end()
