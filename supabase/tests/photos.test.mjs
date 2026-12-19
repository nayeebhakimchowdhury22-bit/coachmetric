// Progress photos against a real, disposable Postgres. Invented names only; images are tiny fake WebP headers.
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
// 'RIFF' + size + 'WEBP' + filler: enough for the header check.
const webp = (fill = 1, n = 40) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(n - 12, fill)])
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)])

const U = {}, C = {}
let WS, WX
const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
async function client(key, name, ws) {
  U[key] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[key], `ph-${key}@example.com`])
  const mid = await member(ws, U[key], 'client')
  C[key] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [ws, mid, name])).rows[0].id
}
const SAVE = 'select public.save_progress_photo($1, $2, $3, $4, $5, $6, $7) id'
const save = (who, f = {}, ws = WS) => as(who, SAVE, [ws, f.date ?? TODAY, f.pose ?? 'front', f.image ?? webp(), f.thumb ?? webp(2), f.w ?? 900, f.h ?? 1200]).then((r) => r[0].id)
const list = (who, ws = WS) => as(who, 'select id, client_id, local_date::text d, pose from public.progress_photos where workspace_id = $1 order by pose', [ws])
const read = (who, photo, size = 'full', ws = WS) => as(who, 'select public.progress_photo($1, $2, $3) b', [ws, photo, size]).then((r) => r[0].b)
let TODAY

before(async () => {
  for (const k of ['coach', 'other']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `ph-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Photo Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Photo Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  await client('c1', 'Ada Photo', WS); await client('c2', 'Bo Photo', WS); await client('x1', 'Cy Elsewhere', WX)
  TODAY = (await su('select app.local_today($1)::text d', [WS])).rows[0].d
})
after(() => pool.end())

test('a client adds a photo; only they and the owner can see it', async () => {
  const p = await save(U.c1)
  assert.deepEqual((await list(U.c1)).map((r) => r.id), [p])
  assert.deepEqual((await list(U.coach)).map((r) => r.id), [p])
  assert.equal((await list(U.c2)).length, 0)
  assert.equal((await list(U.other)).length, 0)
  assert.equal((await list(U.coach, WS)).length, 1)
  // An owner without a second factor sees nothing.
  assert.equal((await as(U.coach, 'select id from public.progress_photos where workspace_id = $1', [WS], 'aal1')).length, 0)
})

test('image bytes only come through the checked function', async () => {
  const [p] = await list(U.c1)
  await assert.rejects(as(U.c1, 'select image from public.progress_photos where id = $1', [p.id]), /permission denied/)
  await assert.rejects(as(U.coach, 'select thumb from public.progress_photos where id = $1', [p.id]), /permission denied/)
  assert.equal(Buffer.from(await read(U.c1, p.id), 'base64').subarray(0, 4).toString(), 'RIFF')
  assert.equal(Buffer.from(await read(U.coach, p.id, 'thumb'), 'base64').at(20), 2)
  assert.equal(await read(U.c2, p.id), null)
  assert.equal(await read(U.other, p.id, 'full', WS), null)
  assert.equal(await read(U.other, p.id, 'full', WX), null)
  assert.equal(await read(U.coach, p.id, 'full', WX), null)
})

test('one photo per pose per day; adding again replaces it', async () => {
  const before = (await list(U.c1)).find((r) => r.pose === 'front').id
  const again = await save(U.c1, { image: webp(9) })
  const rows = await list(U.c1)
  assert.equal(rows.filter((r) => r.pose === 'front').length, 1)
  assert.notEqual(again, before)
  assert.equal(await read(U.c1, before), null)
  await save(U.c1, { pose: 'side' }); await save(U.c1, { pose: 'back' })
  assert.deepEqual((await list(U.c1)).map((r) => r.pose), ['back', 'front', 'side'])
})

test('dates, poses and files are checked', async () => {
  const plus = (n) => new Date(Date.parse(TODAY + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
  await assert.rejects(save(U.c1, { date: plus(1) }), /photo_date/)
  await assert.rejects(save(U.c1, { date: plus(-31) }), /photo_date/)
  await save(U.c1, { date: plus(-30) })
  await assert.rejects(save(U.c1, { pose: 'selfie' }), /photo_pose/)
  await assert.rejects(save(U.c1, { image: png }), /photo_invalid/)
  await assert.rejects(save(U.c1, { thumb: webp(1, 95000) }), /photo_invalid/)
  await assert.rejects(save(U.c1, { w: 4000 }), /photo_invalid/)
  await assert.rejects(save(U.coach), /forbidden/)
  await assert.rejects(save(U.x1), /forbidden/)
})

test('an archived client cannot add, but can still see and delete their photos', async () => {
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c2])
  await assert.rejects(save(U.c2), /forbidden/)
  await su('update public.client_profiles set archived_at = null where id = $1', [C.c2])
  const p = await save(U.c2)
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c2])
  assert.equal((await list(U.c2)).length, 1)
  assert.equal((await as(U.c2, 'select public.delete_progress_photo($1, $2) ok', [WS, p]))[0].ok, true)
  assert.equal((await list(U.c2)).length, 0)
  await su('update public.client_profiles set archived_at = null where id = $1', [C.c2])
})

test('only the client deletes their own photos', async () => {
  const [p] = await list(U.c1)
  await assert.rejects(as(U.coach, 'select public.delete_progress_photo($1, $2)', [WS, p.id]), /forbidden/)
  assert.equal((await as(U.c2, 'select public.delete_progress_photo($1, $2) ok', [WS, p.id]))[0].ok, false)
  assert.equal((await as(U.c1, 'select public.delete_progress_photo($1, $2) ok', [WS, p.id]))[0].ok, true)
  assert.equal(await read(U.coach, p.id), null)
})

test('the data download includes photos; erasing the client removes them', async () => {
  const { e } = (await su('select app.client_export($1) e', [C.c1])).rows[0]
  assert.ok(e.progress_photos.length >= 3)
  assert.ok(e.progress_photos.every((x) => x.pose && x.date && x.image_webp_base64))
  assert.ok('board_votes' in e, 'earlier export sections are kept')
  await su("select app.erase_client($1, 'owner_erasure')", [C.c1])
  assert.equal((await su('select count(*)::int n from public.progress_photos where client_id = $1', [C.c1])).rows[0].n, 0)
})
