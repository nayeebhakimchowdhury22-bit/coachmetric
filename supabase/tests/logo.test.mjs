// Logo upload and app icons against a real, disposable Postgres. Invented names only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import sharp from 'sharp'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()
async function as(user, sql, params = [], aal = 'aal2', role = 'authenticated') {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query(`set local role ${role}`)
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(user ? { sub: user, aal } : { role: 'anon' })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const png = (w, h, bg = '#1e3a8a') => sharp({ create: { width: w, height: h, channels: 3, background: bg } }).png().toBuffer()

const U = {}
let WS, WX, SET
const save = (u, s = SET, w = WS, aal = 'aal2') => as(u, 'select public.save_logo($1, $2, $3, $4, $5) v', [w, s.logo, s.i192, s.i512, s.i180], aal).then((r) => r[0].v)
const asset = (v, kind, w = WS) => as(null, 'select public.brand_asset($1, $2, $3) b', [w, v, kind], 'aal1', 'anon').then((r) => r[0].b)

before(async () => {
  for (const k of ['coach', 'other', 'client']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `logo-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name, business_name) values ('Logo Coaching', 'Peak Form') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Logo Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (w, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [w, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  const mid = await member(WS, U.client, 'client')
  await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now())', [WS, mid, 'Rae Test'])
  SET = { logo: await png(300, 120), i192: await png(192, 192, '#ffffff'), i512: await png(512, 512, '#ffffff'), i180: await png(180, 180, '#ffffff') }
})
after(() => pool.end())

test('the owner saves a logo set; the workspace records its fingerprint and shape', async () => {
  const v = await save(U.coach)
  assert.match(v, /^[0-9a-f]{16}$/)
  const w = (await su('select logo_version, logo_ratio from public.workspaces where id = $1', [WS])).rows[0]
  assert.equal(w.logo_version, v)
  assert.equal(Number(w.logo_ratio), 2.5)
  assert.equal((await su("select count(*)::int n from public.audit_log where workspace_id = $1 and action = 'logo_saved'", [WS])).rows[0].n, 1)
})

test('only the owner, with a second factor, can change the logo', async () => {
  await assert.rejects(save(U.client), /forbidden/)
  await assert.rejects(save(U.other), /forbidden/)
  await assert.rejects(save(U.coach, SET, WS, 'aal1'), /forbidden/)
  await assert.rejects(as(U.client, 'select public.remove_logo($1)', [WS]), /forbidden/)
  await assert.rejects(as(null, 'select public.save_logo($1, $2, $3, $4, $5)', [WS, SET.logo, SET.i192, SET.i512, SET.i180], 'aal1', 'anon'), /permission denied/)
})

test('the database refuses anything but PNGs of the expected sizes', async () => {
  const jpeg = await sharp(SET.logo).jpeg().toBuffer()
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  await assert.rejects(save(U.coach, { ...SET, logo: jpeg }), /logo_invalid/)
  await assert.rejects(save(U.coach, { ...SET, logo: svg }), /logo_invalid/)
  await assert.rejects(save(U.coach, { ...SET, i192: await png(200, 200) }), /logo_invalid/)
  await assert.rejects(save(U.coach, { ...SET, i512: SET.i192 }), /logo_invalid/)
  await assert.rejects(save(U.coach, { ...SET, logo: await png(40, 40) }), /logo_invalid/)
  await assert.rejects(save(U.coach, { ...SET, logo: await png(600, 200) }), /logo_invalid/)
  // A PNG signature followed by junk has no readable header.
  await assert.rejects(save(U.coach, { ...SET, logo: Buffer.concat([SET.logo.subarray(0, 8), Buffer.alloc(100, 1)]) }), /logo_invalid/)
})

test('nobody reads or writes the image table directly', async () => {
  for (const u of [U.coach, U.client]) {
    await assert.rejects(as(u, 'select * from public.brand_assets'), /permission denied/)
    await assert.rejects(as(u, 'delete from public.brand_assets'), /permission denied/)
  }
  await assert.rejects(as(U.coach, 'update public.workspaces set logo_version = $2 where id = $1', [WS, 'ffffffffffffffff']), /permission denied/)
})

test('images load only with the live fingerprint, and stop once replaced or removed', async () => {
  const v1 = (await su('select logo_version from public.workspaces where id = $1', [WS])).rows[0].logo_version
  assert.deepEqual(Buffer.from(await asset(v1, 'logo'), 'base64'), SET.logo)
  assert.deepEqual(Buffer.from(await asset(v1, '512'), 'base64'), SET.i512)
  assert.equal(await asset(v1, 'svg'), null)
  assert.equal(await asset('0000000000000000', 'logo'), null)
  assert.equal(await asset(v1, 'logo', WX), null)
  const v2 = await save(U.coach, { ...SET, logo: await png(256, 256, '#be123c') })
  assert.notEqual(v2, v1)
  assert.equal(await asset(v1, 'logo'), null)
  assert.ok(await asset(v2, 'logo'))
  await as(U.coach, 'select public.remove_logo($1)', [WS])
  assert.equal(await asset(v2, 'logo'), null)
  assert.equal((await su('select count(*)::int n from public.brand_assets where workspace_id = $1', [WS])).rows[0].n, 0)
  assert.equal((await su('select logo_version from public.workspaces where id = $1', [WS])).rows[0].logo_version, null)
})

test('the Home Screen card gives the client-facing name, colour and icon fingerprint, and nothing for a suspended workspace', async () => {
  const v = await save(U.coach)
  const card = (await as(null, 'select * from public.brand_card($1)', [WS], 'aal1', 'anon'))[0]
  assert.deepEqual(card, { name: 'Peak Form', brand_color: '#047857', logo_version: v })
  await su("update public.workspaces set status = 'suspended' where id = $1", [WS])
  assert.equal((await as(null, 'select * from public.brand_card($1)', [WS], 'aal1', 'anon')).length, 0)
  assert.equal(await asset(v, 'logo'), null)
  await su("update public.workspaces set status = 'active' where id = $1", [WS])
})

test('deleting a workspace deletes its logo', async () => {
  const w = (await su("insert into public.workspaces (name) values ('Short Lived') returning id")).rows[0].id
  await su("insert into public.brand_assets (workspace_id, version, logo, icon_192, icon_512, icon_180, logo_width, logo_height) values ($1, '0123456789abcdef', $2, $3, $4, $5, 300, 120)", [w, SET.logo, SET.i192, SET.i512, SET.i180])
  await su('delete from public.workspaces where id = $1', [w])
  assert.equal((await su('select count(*)::int n from public.brand_assets where workspace_id = $1', [w])).rows[0].n, 0)
})
