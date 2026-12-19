// CM10 exercise catalogue against a real, disposable Postgres. Invented names only.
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

const U = {}
let WS, WX, bench, mine
const save = (u, ws, ex, name, extra = {}) => as(u, 'select public.save_exercise($1,$2,$3,$4,$5,$6,$7,$8,$9) id',
  [ws, ex, name, extra.aliases ?? [], extra.muscle ?? 'chest', extra.equipment ?? 'barbell', extra.cues ?? null, extra.instructions ?? null, extra.video ?? null]).then((r) => r[0].id)

before(async () => {
  for (const k of ['coach', 'other', 'client']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `ex-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Lift Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Lift Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'owner'), ($3,$4,'owner'), ($1,$5,'client')", [WS, U.coach, WX, U.other, U.client])
  bench = (await su("select id from public.exercises where name = 'Bench press' and workspace_id is null")).rows[0].id
})
after(() => pool.end())

test('editing a built-in makes a workspace copy and leaves the built-in alone', async () => {
  const copy = await save(U.coach, WS, bench, 'Bench press', { aliases: ['Flat bench', ' ', 'Flat bench'], cues: 'Feet down, shoulder blades back.' })
  assert.notEqual(copy, bench)
  const [b] = (await su('select cues, workspace_id from public.exercises where id = $1', [bench])).rows
  assert.deepEqual(b, { cues: null, workspace_id: null })
  const [c] = (await su('select workspace_id, source, based_on, aliases from public.exercises where id = $1', [copy])).rows
  assert.deepEqual(c, { workspace_id: WS, source: 'workspace', based_on: bench, aliases: ['Flat bench'] })
  // Editing the copy updates it in place.
  assert.equal(await save(U.coach, WS, copy, 'Bench press (paused)'), copy)
  mine = copy
})

test('names are unique per workspace; links must be https; only owners can save', async () => {
  await assert.rejects(save(U.coach, WS, null, 'bench press (PAUSED)'), /exercise_name_taken/)
  assert.ok(await save(U.other, WX, null, 'Bench press (paused)')) // another workspace may use the same name
  await assert.rejects(save(U.coach, WS, null, 'Sled push', { video: 'javascript:alert(1)' }), /exercise_link_invalid/)
  await assert.rejects(save(U.coach, WS, null, 'Sled push', { video: 'http://example.com/v' }), /exercise_link_invalid/)
  assert.ok(await save(U.coach, WS, null, 'Sled push', { muscle: 'legs', equipment: 'other', video: 'https://example.com/sled' }))
  await assert.rejects(save(U.client, WS, null, 'Client move'), /forbidden/)
  await assert.rejects(save(U.other, WX, mine, 'Stolen'), /exercise_not_found/)
  await assert.rejects(as(U.coach, "insert into public.exercises (name, muscle_group, equipment) values ('x','chest','barbell')"), /permission denied/)
})

test('workspace exercises are visible inside the workspace only', async () => {
  const seen = async (u) => (await as(u, 'select count(*)::int n from public.exercises where id = $1', [mine]))[0].n
  assert.equal(await seen(U.coach), 1); assert.equal(await seen(U.client), 1); assert.equal(await seen(U.other), 0)
  assert.ok((await as(U.other, 'select count(*)::int n from public.exercises where workspace_id is null'))[0].n >= 30)
})

test('favourites are per coach and limited to visible exercises', async () => {
  assert.equal((await as(U.coach, 'select public.set_exercise_favourites($1, $2, true) n', [WS, [bench, mine]]))[0].n, 2)
  assert.equal((await as(U.other, 'select public.set_exercise_favourites($1, $2, true) n', [WX, [mine]]))[0].n, 0)
  assert.equal((await as(U.other, 'select count(*)::int n from public.exercise_favourites'))[0].n, 0)
  assert.equal((await as(U.coach, 'select count(*)::int n from public.exercise_favourites'))[0].n, 2)
  assert.equal((await as(U.coach, 'select public.set_exercise_favourites($1, $2, false) n', [WS, [bench]]))[0].n, 1)
})

test('archived exercises stay in programmes but cannot be added again; other workspaces cannot be used', async () => {
  const p = (await su("insert into public.programmes (workspace_id, name) values ($1, 'Catalogue test') returning id", [WS])).rows[0].id
  const v = (await su('insert into public.programme_versions (workspace_id, programme_id, version) values ($1,$2,1) returning id', [WS, p])).rows[0].id
  const s = (await su("insert into public.programme_sessions (workspace_id, version_id, position, name) values ($1,$2,1,'Day 1') returning id", [WS, v])).rows[0].id
  await su('insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high) values ($1,$2,1,$3,3,6,8)', [WS, s, mine])
  await as(U.coach, 'select public.archive_exercise($1, $2, true)', [WS, mine])
  assert.equal((await su('select count(*)::int n from public.session_exercises where exercise_id = $1', [mine])).rows[0].n, 1)
  await assert.rejects(su('insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high) values ($1,$2,2,$3,3,6,8)', [WS, s, mine]), /exercise_archived/)
  const theirs = (await su("select id from public.exercises where workspace_id = $1 limit 1", [WX])).rows[0].id
  await assert.rejects(su('insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high) values ($1,$2,3,$3,3,6,8)', [WS, s, theirs]), /exercise_not_found/)
  await assert.rejects(as(U.coach, 'select public.archive_exercise($1, $2, true)', [WS, bench]), /exercise_not_found/)
  // A new exercise may now reuse the archived name; restoring the old one then clashes.
  assert.ok(await save(U.coach, WS, null, 'Bench press (paused)'))
  await assert.rejects(as(U.coach, 'select public.archive_exercise($1, $2, false)', [WS, mine]), /exercise_name_taken/)
})
