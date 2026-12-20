// Exercise animation library against a real, disposable Postgres. Invented names and ids only.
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

const A = 'cm_a000000000000001', B = 'cm_a000000000000002', C = 'cm_a000000000000003', GHOST = 'cm_ffffffffffffffff'
const VEC = 'function body(canvas,t,o){/* test renderer: invented */ canvas.getContext("2d")}' + ' '.repeat(40)
const PRESS = 'function draw(canvas,t,mode){/* test renderer: invented */ canvas.getContext("2d")}' + ' '.repeat(40)
const cat = (extra = {}) => [
  { exercise_id: A, name: 'Test Sit-Up', category: 'Core', level: 'Beginner', target: 'Core', muscle_group: 'core', equipment: 'bodyweight', equipment_detail: 'Bodyweight', flag: 'Standard review', ...extra },
  { exercise_id: B, name: 'Bench press', category: 'Strength', level: 'Intermediate', target: 'Chest', muscle_group: 'chest', equipment: 'barbell', equipment_detail: 'Barbell', flag: null },
  { exercise_id: C, name: 'Test Partner Drill', category: 'Strength', level: 'Unrated', target: 'Core', muscle_group: 'core', equipment: 'other', equipment_detail: 'Partner', flag: 'Partner setup' },
]
const manifest = (cue = 'Keep the movement controlled.') => [
  { exercise_id: A, status: 'approved', profile: 'situp', gear: 'none', muscle: 'Core', cue, asset: 'clips/x.html' },
  { exercise_id: B, status: 'pending_review', profile: 'press0', gear: 'bar', muscle: 'Chest', cue: 'Bar over the wrists.', asset: 'clips/y.html' },
  { exercise_id: C, status: 'unrendered', profile: null },
  { exercise_id: GHOST, status: 'pending_review', profile: 'situp', gear: 'none', muscle: 'Core', cue: 'Nothing matches this.', asset: 'clips/z.html' },
  { exercise_id: 'not-an-id', status: 'pending_review', profile: 'situp', gear: 'none', muscle: 'Core', cue: 'x', asset: 'clips/q.html' },
]

const U = {}
let WS, WX, assetA, assetB
const exId = async (cid) => (await su('select id from public.exercises where catalogue_id = $1', [cid])).rows[0].id

before(async () => {
  for (const k of ['admin', 'coach', 'client', 'other', 'otherClient']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `motion-${k}@example.com`])
  }
  await su('insert into public.platform_admins (user_id) values ($1)', [U.admin])
  WS = (await su("insert into public.workspaces (name) values ('Motion Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Motion Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'owner'), ($1,$3,'client'), ($4,$5,'owner'), ($4,$6,'client')",
    [WS, U.coach, U.client, WX, U.other, U.otherClient])
})
after(() => pool.end())

test('only a platform admin with MFA can import', async () => {
  await assert.rejects(as(U.coach, 'select public.import_exercise_catalogue($1::jsonb)', [JSON.stringify(cat())]), /forbidden/)
  await assert.rejects(as(U.admin, 'select public.import_exercise_catalogue($1::jsonb)', [JSON.stringify(cat())], 'aal1'), /forbidden/)
  await assert.rejects(as(U.client, 'select public.upload_motion_renderer($1, $2)', [VEC, PRESS]), /forbidden/)
  await assert.rejects(as(U.coach, 'select public.review_motion($1, $2, $3)', [id(), 'approved', null]), /forbidden/)
})

test('catalogue import adds built-ins by exact id beside the originals; re-import updates labels in place', async () => {
  const before34 = (await su('select id, name from public.exercises where workspace_id is null and catalogue_id is null order by id')).rows
  const [{ r }] = await as(U.admin, 'select public.import_exercise_catalogue($1::jsonb) r', [JSON.stringify([...cat(), { exercise_id: 'cm_bad', name: 'x' }])])
  assert.deepEqual(r, { added: 3, updated: 0, unchanged: 0, invalid: ['cm_bad'] })
  // "Bench press" exists as an original built-in too: both stay, with different ids.
  const benches = (await su("select catalogue_id from public.exercises where lower(name) = 'bench press' and workspace_id is null order by catalogue_id nulls first")).rows
  assert.deepEqual(benches.map((b) => b.catalogue_id), [null, B])
  const idA = await exId(A)
  const [{ r: again }] = await as(U.admin, 'select public.import_exercise_catalogue($1::jsonb) r', [JSON.stringify(cat({ name: 'Test Sit-Up (3/4)' }))])
  assert.deepEqual(again, { added: 0, updated: 1, unchanged: 2, invalid: [] })
  assert.equal(await exId(A), idA)
  assert.deepEqual((await su('select id, name from public.exercises where workspace_id is null and catalogue_id is null order by id')).rows, before34)
})

test('manifest import: exact matches only, unrendered skipped, everything pending', async () => {
  await assert.rejects(as(U.admin, 'select public.import_motion_manifest($1::jsonb)', [JSON.stringify(manifest())]), /motion_renderer_missing/)
  await assert.rejects(as(U.admin, 'select public.upload_motion_renderer($1, $2)', ['alert(1)', PRESS]), /motion_renderer_invalid/)
  const [{ v }] = await as(U.admin, 'select public.upload_motion_renderer($1, $2) v', [VEC, PRESS])
  const [{ v: same }] = await as(U.admin, 'select public.upload_motion_renderer($1, $2) v', [VEC, PRESS])
  assert.equal(same, v)
  const [{ r }] = await as(U.admin, 'select public.import_motion_manifest($1::jsonb) r', [JSON.stringify(manifest())])
  assert.deepEqual(r, { added: 2, unchanged: 0, unrendered: 1, unmatched: [GHOST], invalid: ['not-an-id'], renderer: v })
  const rows = (await su('select catalogue_id, version, status from public.motion_assets order by catalogue_id')).rows
  assert.deepEqual(rows, [{ catalogue_id: A, version: 1, status: 'pending_review' }, { catalogue_id: B, version: 1, status: 'pending_review' }])
  const [{ r: again }] = await as(U.admin, 'select public.import_motion_manifest($1::jsonb) r', [JSON.stringify(manifest())])
  assert.equal(again.added, 0); assert.equal(again.unchanged, 2)
  assetA = (await su('select id from public.motion_assets where catalogue_id = $1', [A])).rows[0].id
  assetB = (await su('select id from public.motion_assets where catalogue_id = $1', [B])).rows[0].id
  assert.equal((await su("select count(*)::int n from public.motion_imports where kind = 'manifest'")).rows[0].n, 2)
})

test('pending animations play for the admin only', async () => {
  assert.equal((await as(U.admin, 'select public.motion_frame(null, $1) f', [assetA]))[0].f.status, 'pending_review')
  assert.equal((await as(U.client, 'select public.motion_frame($1, $2) f', [WS, assetA]))[0].f, null)
  assert.equal((await as(U.coach, 'select public.motion_frame($1, $2) f', [WS, assetA]))[0].f, null)
  assert.deepEqual(await as(U.client, 'select * from public.motion_index($1)', [WS]), [])
  // Nobody but the admin reads the queue or renderers directly.
  assert.deepEqual(await as(U.coach, 'select id from public.motion_assets'), [])
  await assert.rejects(as(U.coach, 'select version from public.motion_renderers'), /permission denied/)
  await assert.rejects(as(U.coach, "update public.motion_assets set status = 'approved'"), /permission denied/)
})

test('approval is per version and needs a reason to reject', async () => {
  await assert.rejects(as(U.admin, 'select public.review_motion($1, $2, $3)', [assetB, 'rejected', ' ']), /motion_reason_needed/)
  await as(U.admin, 'select public.review_motion($1, $2, $3)', [assetB, 'rejected', 'Grip is wrong for this variation.'])
  await as(U.admin, 'select public.review_motion($1, $2, $3)', [assetA, 'approved', null])
  const idx = await as(U.client, 'select exercise_id, asset_id, catalogue_id, hidden from public.motion_index($1)', [WS])
  assert.deepEqual(idx, [{ exercise_id: await exId(A), asset_id: assetA, catalogue_id: A, hidden: false }])
  const [{ f }] = await as(U.client, 'select public.motion_frame($1, $2) f', [WS, assetA])
  assert.equal(f.profile, 'situp'); assert.equal(f.vector_js, VEC); assert.equal(f.name, 'Test Sit-Up (3/4)')
  assert.equal((await as(U.client, 'select public.motion_frame($1, $2) f', [WS, assetB]))[0].f, null)
  // Someone outside the workspace can't use it to play anything.
  await assert.rejects(as(U.otherClient, 'select * from public.motion_index($1)', [WS]), /forbidden/)
  assert.equal((await as(U.otherClient, 'select public.motion_frame($1, $2) f', [WS, assetA]))[0].f, null)
  assert.equal((await su('select count(*)::int n from public.motion_reviews')).rows[0].n, 2)
})

test('a changed animation is a new pending version; the approved one keeps playing', async () => {
  const [{ r }] = await as(U.admin, 'select public.import_motion_manifest($1::jsonb) r', [JSON.stringify(manifest('Brace, then curl up halfway.'))])
  assert.equal(r.added, 1)
  const v2 = (await su('select id, version, status from public.motion_assets where catalogue_id = $1 and version = 2', [A])).rows[0]
  assert.equal(v2.status, 'pending_review')
  assert.equal((await as(U.client, 'select asset_id from public.motion_index($1)', [WS]))[0].asset_id, assetA)
  assert.equal((await as(U.client, 'select public.motion_frame($1, $2) f', [WS, v2.id]))[0].f, null)
  await as(U.admin, 'select public.review_motion($1, $2, $3)', [v2.id, 'approved', null])
  assert.equal((await as(U.client, 'select asset_id from public.motion_index($1)', [WS]))[0].asset_id, v2.id)
  assert.equal((await as(U.client, 'select public.motion_frame($1, $2) f', [WS, assetA]))[0].f, null) // superseded
  assetA = v2.id
})

test("a coach's copy uses the catalogue animation; hiding is per workspace", async () => {
  const copy = (await as(U.coach, 'select public.save_exercise($1,$2,$3,$4,$5,$6,$7,$8,$9) id',
    [WS, await exId(A), 'My sit-up', [], 'core', 'bodyweight', 'Slow on the way down.', null, null]))[0].id
  let idx = await as(U.client, 'select exercise_id from public.motion_index($1) order by exercise_id', [WS])
  assert.ok(idx.some((x) => x.exercise_id === copy))
  await assert.rejects(as(U.client, 'select public.set_motion_hidden($1, $2, true)', [WS, A]), /forbidden/)
  await as(U.coach, 'select public.set_motion_hidden($1, $2, true)', [WS, A])
  assert.deepEqual(await as(U.client, 'select * from public.motion_index($1)', [WS]), [])
  assert.equal((await as(U.client, 'select public.motion_frame($1, $2) f', [WS, assetA]))[0].f, null)
  // The coach still sees it, flagged, and can preview it.
  idx = await as(U.coach, 'select hidden from public.motion_index($1)', [WS])
  assert.ok(idx.length === 2 && idx.every((x) => x.hidden))
  assert.ok((await as(U.coach, 'select public.motion_frame($1, $2) f', [WS, assetA]))[0].f)
  // Another workspace is unaffected and can't see this workspace's choice.
  assert.equal((await as(U.otherClient, 'select count(*)::int n from public.motion_index($1)', [WX]))[0].n, 1)
  assert.deepEqual(await as(U.other, 'select * from public.workspace_motion_hidden'), [])
  await as(U.coach, 'select public.set_motion_hidden($1, $2, false)', [WS, A])
  assert.equal((await as(U.client, 'select count(*)::int n from public.motion_index($1)', [WS]))[0].n, 2)
})

test('arms is split into biceps and triceps', async () => {
  const mg = async (n) => (await su('select muscle_group from public.exercises where name = $1 and workspace_id is null and catalogue_id is null', [n])).rows[0].muscle_group
  assert.deepEqual([await mg('Bicep curl'), await mg('Hammer curl'), await mg('Triceps pushdown')], ['biceps', 'biceps', 'triceps'])
  assert.equal((await su("select count(*)::int n from public.exercises where muscle_group = 'arms'")).rows[0].n, 0)
  const save = (muscle) => as(U.coach, 'select public.save_exercise($1,null,$2,$3,$4,$5,null,null,null) id', [WS, `Rope overhead extension ${muscle}`, [], muscle, 'cable'])
  assert.ok((await save('triceps'))[0].id)
  await assert.rejects(save('arms'), /exercise_fields_invalid/)
})
