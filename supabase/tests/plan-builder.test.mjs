// CM11 plan builder and execution against a real, disposable Postgres. Invented names only.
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
function addDays(iso, n) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10) }

const U = {}, C = {}, X = {}
let WS, WX, today, pid, vid

const ex = (name) => su('select id from public.exercises where name = $1 and workspace_id is null', [name]).then((r) => r.rows[0].id)
const saveProg = (u, prog, name, sessions, publish) =>
  as(u, 'select public.save_programme($1, $2, $3, $4::jsonb, $5) id', [WS, prog, name, JSON.stringify(sessions), publish]).then((r) => r[0].id)

before(async () => {
  for (const k of ['coach', 'other', 'c1']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `pb-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Plan Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Plan Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  const mid = await member(WS, U.c1, 'client')
  C.c1 = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, mid, 'Pip Test'])).rows[0].id
  for (const [k, n] of [['bench', 'Bench press'], ['db', 'Incline DB press'], ['pushup', 'Push-up'], ['row', 'Barbell row'], ['squat', 'Back squat']]) X[k] = await ex(n)
  today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
})
after(() => pool.end())

const rich = (extra = {}) => ({
  exercise_id: X.bench, sets: 3, rep_low: 6, rep_high: 8, start_kg: 60, load_unit: 'lb', effort_kind: 'rir', effort: 2,
  rest_seconds: 120, tempo: '3-1-x-0', alternatives: [X.db, X.pushup], note: 'Pause each rep on the chest.', ...extra,
})

test('a prescription keeps unit, effort, rest, tempo, alternatives and a coach note', async () => {
  vid = await saveProg(U.coach, null, 'Upper focus', [{ name: 'Upper A', exercises: [rich(), { exercise_id: X.row, sets: 3, rep_low: 8, rep_high: 10 }] }], true)
  pid = (await su('select programme_id from public.programme_versions where id = $1', [vid])).rows[0].programme_id
  const rows = (await su(`select x.load_unit, x.effort_kind, x.effort::text, x.rest_seconds, x.tempo, x.alternatives, x.note
                            from public.session_exercises x join public.programme_sessions s on s.id = x.session_id
                           where s.version_id = $1 order by x.position`, [vid])).rows
  assert.deepEqual(rows[0], { load_unit: 'lb', effort_kind: 'rir', effort: '2.0', rest_seconds: 120, tempo: '3-1-X-0',
    alternatives: [X.db, X.pushup].sort(), note: 'Pause each rep on the chest.' })
  assert.deepEqual(rows[1], { load_unit: 'kg', effort_kind: null, effort: null, rest_seconds: null, tempo: null, alternatives: [], note: null })
})

test('bad prescriptions are refused', async () => {
  const one = (e) => saveProg(U.coach, null, 'Bad', [{ name: 'Day', exercises: [rich(e)] }], false)
  await assert.rejects(one({ alternatives: [X.bench] }), /alternatives_invalid/)
  await assert.rejects(one({ alternatives: [X.db, X.pushup, X.row] }), /alternatives_invalid/)
  await assert.rejects(one({ alternatives: 'nope' }), /alternatives_invalid/)
  await assert.rejects(one({ effort_kind: 'rpe', effort: null }), /session_exercises_effort_pair/)
  await assert.rejects(one({ effort: 11 }), /check constraint/)
  await assert.rejects(one({ tempo: 'slow' }), /check constraint/)
  await assert.rejects(one({ rest_seconds: 1200 }), /check constraint/)
  await assert.rejects(one({ note: 'x'.repeat(201) }), /check constraint/)
  // Another workspace's exercise and archived exercises cannot be alternatives.
  const theirs = (await as(U.other, 'select public.save_exercise($1, null, $2, $3, $4, $5, null, null, null) id', [WX, 'Their press', [], 'chest', 'barbell']))[0].id
  await assert.rejects(one({ alternatives: [theirs] }), /alternatives_invalid/)
  const mine = (await as(U.coach, 'select public.save_exercise($1, null, $2, $3, $4, $5, null, null, null) id', [WS, 'Old press', [], 'chest', 'barbell']))[0].id
  await as(U.coach, 'select public.archive_exercise($1, $2, true)', [WS, mine])
  await assert.rejects(one({ alternatives: [mine] }), /alternatives_invalid/)
})

test('duplicating makes an editable draft copy and leaves the original alone', async () => {
  const copy = (await as(U.coach, 'select public.duplicate_programme($1, $2) id', [WS, pid]))[0].id
  const [p] = (await su('select name from public.programmes where id = $1', [copy])).rows
  assert.equal(p.name, 'Copy of Upper focus')
  const [v] = (await su('select version, published_at from public.programme_versions where programme_id = $1', [copy])).rows
  assert.deepEqual(v, { version: 1, published_at: null })
  const rows = (await su(`select x.position, x.exercise_id, x.tempo, x.alternatives from public.session_exercises x
                            join public.programme_sessions s on s.id = x.session_id join public.programme_versions v on v.id = s.version_id
                           where v.programme_id = $1 order by x.position`, [copy])).rows
  assert.equal(rows.length, 2)
  assert.equal(rows[0].exercise_id, X.bench); assert.equal(rows[0].tempo, '3-1-X-0'); assert.equal(rows[0].alternatives.length, 2)
  // The copy can be saved again as a draft; the original's published version is untouched.
  await saveProg(U.coach, copy, 'Upper focus (block 2)', [{ name: 'Upper A', exercises: [rich({ sets: 4 })] }], false)
  assert.equal((await su('select count(*)::int n from public.programme_versions where programme_id = $1', [pid])).rows[0].n, 1)
  await assert.rejects(as(U.c1, 'select public.duplicate_programme($1, $2)', [WS, pid]), /forbidden/)
  await assert.rejects(as(U.other, 'select public.duplicate_programme($1, $2)', [WX, pid]), /not_found/)
})

test('a client may swap in one of the coach alternatives and the set says what it replaced', async () => {
  await as(U.coach, 'select public.assign_programme($1, $2, $3::date)', [C.c1, vid, addDays(today, -1)])
  const session = (await su('select id from public.programme_sessions where version_id = $1', [vid])).rows[0].id
  const log = (sets) => as(U.c1, 'select public.log_workout_timed($1, $2, $3, app.local_today($1), $4::jsonb, null) id', [WS, id(), session, JSON.stringify(sets)])
  // Not an alternative of anything in the session.
  await assert.rejects(log([{ exercise_id: X.squat, substitute_for: X.bench, set_number: 1, kg: 50, reps: 5 }]), /exercise_not_in_session/)
  // An alternative, but named against the wrong prescribed exercise.
  await assert.rejects(log([{ exercise_id: X.db, substitute_for: X.row, set_number: 1, kg: 20, reps: 8 }]), /exercise_not_in_session/)
  const [w] = await log([
    { exercise_id: X.db, substitute_for: X.bench, set_number: 1, kg: 22, reps: 8, warmup: true },
    { exercise_id: X.db, substitute_for: X.bench, set_number: 2, kg: 26, reps: 8 },
    { exercise_id: X.row, set_number: 1, kg: 50, reps: 10 },
  ])
  const rows = (await su('select exercise_id, substitute_for, warmup from public.set_logs where workout_id = $1 order by exercise_id, set_number', [w.id])).rows
  assert.deepEqual(rows.filter((r) => r.exercise_id === X.db).map((r) => [r.substitute_for, r.warmup]), [[X.bench, true], [X.bench, false]])
  assert.equal(rows.find((r) => r.exercise_id === X.row).substitute_for, null)
  // The coach can read it; the client export lists it.
  assert.equal((await as(U.coach, 'select count(*)::int n from public.set_logs where substitute_for = $1', [X.bench]))[0].n, 2)
  const exp = (await su('select app.client_export($1) e', [C.c1])).rows[0].e
  assert.equal(exp.substituted_sets.length, 2)
  assert.equal(exp.substituted_sets[0].instead_of, 'Bench press')
})
