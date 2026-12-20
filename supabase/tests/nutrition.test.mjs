// Nutrition (meals and targets) against a real, disposable Postgres. Invented names only; images are fake WebP headers.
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
  U[key] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[key], `nu-${key}@example.com`])
  const mid = await member(ws, U[key], 'client')
  C[key] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [ws, mid, name])).rows[0].id
}
const SAVE = 'select public.save_meal($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) id'
const meal = (who, f = {}, ws = WS) => as(who, SAVE, [ws, f.id ?? null, f.date ?? TODAY, f.time ?? '08:30', f.name ?? 'Porridge', f.kcal ?? null, f.p ?? null, f.c ?? null, f.f ?? null, f.note ?? null]).then((r) => r[0].id)
const meals = (who, ws = WS) => as(who, 'select id, client_id, name, kcal, coach_note from public.meals where workspace_id = $1 order by eaten_at, name', [ws])
const target = (who, client, v = {}) => as(who, 'select public.set_nutrition_targets($1, $2, $3, $4, $5, $6::date)', [client, v.kcal ?? null, v.p ?? null, v.c ?? null, v.f ?? null, v.from ?? TODAY])
const plus = (n) => new Date(Date.parse(TODAY + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
let TODAY

before(async () => {
  for (const k of ['coach', 'other']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `nu-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Food Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Food Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  await client('c1', 'Ada Food', WS); await client('c2', 'Bo Food', WS); await client('x1', 'Cy Elsewhere', WX)
  TODAY = (await su('select app.local_today($1)::text d', [WS])).rows[0].d
})
after(() => pool.end())

test('a client logs a meal with or without numbers; only they and the owner can see it', async () => {
  const a = await meal(U.c1, { name: 'Porridge', kcal: 420, p: 18, c: 60, f: 11 })
  const b = await meal(U.c1, { name: 'Sandwich', time: '13:00' }) // no numbers: logged, not zero
  const rows = await meals(U.c1)
  assert.deepEqual(rows.map((r) => r.id), [a, b])
  assert.equal(rows[1].kcal, null)
  assert.deepEqual((await meals(U.coach)).map((r) => r.id), [a, b])
  assert.equal((await meals(U.c2)).length, 0)
  assert.equal((await meals(U.other)).length, 0)
  assert.equal((await as(U.coach, 'select id from public.meals where workspace_id = $1', [WS], 'aal1')).length, 0)
})

test('editing keeps the meal; dates, names and numbers are checked', async () => {
  const [m] = await meals(U.c1)
  assert.equal(await meal(U.c1, { id: m.id, name: 'Oats and berries', kcal: 450 }), m.id)
  assert.equal((await meals(U.c1)).find((r) => r.id === m.id).name, 'Oats and berries')
  await assert.rejects(meal(U.c2, { id: m.id }), /meal_not_found/)
  await assert.rejects(meal(U.c1, { date: plus(1) }), /date_out_of_window/)
  await assert.rejects(meal(U.c1, { date: plus(-31) }), /date_out_of_window/)
  await meal(U.c1, { date: plus(-30), name: 'Old dinner' })
  await assert.rejects(meal(U.c1, { name: '  ' }), /meal_invalid/)
  await assert.rejects(meal(U.c1, { kcal: 9000 }), /meal_invalid/)
  await assert.rejects(meal(U.c1, { p: -1 }), /meal_invalid/)
  await assert.rejects(meal(U.coach), /forbidden/)
  await assert.rejects(meal(U.x1), /forbidden/)
})

test('meal photos: WebP only, bytes only through the checked function', async () => {
  const [m] = await meals(U.c1)
  await assert.rejects(as(U.c1, 'select public.set_meal_photo($1, $2, $3, $4)', [WS, m.id, png, webp()]), /photo_invalid/)
  await assert.rejects(as(U.c1, 'select public.set_meal_photo($1, $2, $3, $4)', [WS, m.id, webp(), null]), /photo_invalid/)
  await as(U.c1, 'select public.set_meal_photo($1, $2, $3, $4)', [WS, m.id, webp(3), webp(4)])
  await assert.rejects(as(U.c1, 'select photo from public.meals where id = $1', [m.id]), /permission denied/)
  const read = (who, size = 'full') => as(who, 'select public.meal_photo($1, $2, $3) b', [WS, m.id, size]).then((r) => r[0].b)
  assert.equal(Buffer.from(await read(U.c1), 'base64').at(20), 3)
  assert.equal(Buffer.from(await read(U.coach, 'thumb'), 'base64').at(20), 4)
  assert.equal(await read(U.c2), null)
  assert.equal(await read(U.other), null)
  await assert.rejects(as(U.c2, 'select public.set_meal_photo($1, $2, $3, $4)', [WS, m.id, webp(), webp()]), /meal_not_found/)
  await as(U.c1, 'select public.set_meal_photo($1, $2, null, null)', [WS, m.id])
  assert.equal(await read(U.c1), null)
})

test('the coach leaves feedback the client sees; nobody else can', async () => {
  const [m] = await meals(U.c1)
  await as(U.coach, 'select public.comment_meal($1, $2, $3)', [WS, m.id, 'Good protein. Add some fruit.'])
  assert.equal((await meals(U.c1)).find((r) => r.id === m.id).coach_note, 'Good protein. Add some fruit.')
  await assert.rejects(as(U.c1, 'select public.comment_meal($1, $2, $3)', [WS, m.id, 'I approve']), /forbidden/)
  await assert.rejects(as(U.other, 'select public.comment_meal($1, $2, $3)', [WS, m.id, 'x']), /forbidden/)
  await assert.rejects(as(U.other, 'select public.comment_meal($1, $2, $3)', [WX, m.id, 'x']), /meal_not_found/)
  await as(U.coach, 'select public.comment_meal($1, $2, $3)', [WS, m.id, ''])
  assert.equal((await meals(U.c1)).find((r) => r.id === m.id).coach_note, null)
})

test('targets: only the owner sets them, history is kept, all nulls removes them', async () => {
  await target(U.coach, C.c1, { kcal: 2200, p: 150, from: plus(-5) })
  await target(U.coach, C.c1, { kcal: 2000, p: 160, c: 200, f: 70 })
  const rows = await as(U.c1, 'select kcal, protein_g::float p, starts_on::text s, ends_on::text e from public.nutrition_targets where client_id = $1 order by starts_on', [C.c1])
  assert.deepEqual(rows.map((r) => [r.kcal, r.s, r.e]), [[2200, plus(-5), plus(-1)], [2000, TODAY, null]])
  assert.equal((await as(U.c2, 'select id from public.nutrition_targets where client_id = $1', [C.c1])).length, 0)
  await assert.rejects(target(U.c1, C.c1, { kcal: 3000 }), /forbidden/)
  await assert.rejects(target(U.other, C.c1, { kcal: 3000 }), /forbidden/)
  await assert.rejects(target(U.coach, C.c1, { kcal: 100 }), /value_out_of_range/)
  await assert.rejects(target(U.coach, C.c1, { kcal: 2000, from: plus(-30) }), /date_out_of_window/)
  await target(U.coach, C.c1, {})
  assert.equal((await su('select count(*)::int n from public.nutrition_targets where client_id = $1 and ends_on is null', [C.c1])).rows[0].n, 0)
})

test('an archived client cannot log, but can still delete; only the client deletes', async () => {
  const m = await meal(U.c2, { name: 'Soup' })
  await assert.rejects(as(U.coach, 'select public.delete_meal($1, $2)', [WS, m]), /forbidden/)
  assert.equal((await as(U.c1, 'select public.delete_meal($1, $2) ok', [WS, m]))[0].ok, false)
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c2])
  await assert.rejects(meal(U.c2), /forbidden/)
  assert.equal((await as(U.c2, 'select public.delete_meal($1, $2) ok', [WS, m]))[0].ok, true)
  await su('update public.client_profiles set archived_at = null where id = $1', [C.c2])
})

test('the data download includes meals and targets; erasing the client removes them', async () => {
  await target(U.coach, C.c1, { kcal: 2100 })
  const { e } = (await su('select app.client_export($1) e', [C.c1])).rows[0]
  assert.ok(e.meals.length >= 3 && e.meals.every((x) => x.name && x.date && x.time))
  assert.ok(e.nutrition_targets.length >= 1)
  assert.ok('messages' in e && 'progress_photos' in e, 'earlier export sections are kept')
  await su("select app.erase_client($1, 'owner_erasure')", [C.c1])
  assert.equal((await su('select count(*)::int n from public.meals where client_id = $1', [C.c1])).rows[0].n, 0)
  assert.equal((await su('select count(*)::int n from public.nutrition_targets where client_id = $1', [C.c1])).rows[0].n, 0)
})
