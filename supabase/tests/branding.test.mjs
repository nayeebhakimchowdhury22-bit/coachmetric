// CM19 profile, branding and preferences against a real, disposable Postgres. Invented names only.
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
let WS, WX
const ws = () => su('select * from public.workspaces where id = $1', [WS]).then((r) => r.rows[0])
const brand = (u, patch, rev, w = WS) => as(u, 'select public.save_branding($1, $2::jsonb, $3) r', [w, JSON.stringify(patch), rev]).then((r) => r[0].r)

before(async () => {
  for (const k of ['coach', 'other', 'client', 'outsider']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `br-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Brand Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Brand Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (w, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [w, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner'); await member(WX, U.outsider, 'client')
  const mid = await member(WS, U.client, 'client')
  await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now())', [WS, mid, 'Rae Test'])
  await su("insert into public.profiles (user_id, display_name) values ($1, 'Sam Coach')", [U.coach])
})
after(() => pool.end())

test('the owner saves name, business name and a real time zone; others cannot', async () => {
  await as(U.coach, 'select public.save_profile($1, $2, $3, $4)', [WS, ' Sam Carter ', ' Carter Coaching ', 'America/New_York'])
  let w = await ws()
  assert.equal(w.business_name, 'Carter Coaching')
  assert.equal(w.time_zone, 'America/New_York')
  assert.equal((await su('select display_name from public.profiles where user_id = $1', [U.coach])).rows[0].display_name, 'Sam Carter')
  await assert.rejects(as(U.coach, 'select public.save_profile($1, $2, $3, $4)', [WS, 'Sam', '', 'Mars/Olympus']), /time_zone_invalid/)
  await assert.rejects(as(U.coach, 'select public.save_profile($1, $2, $3, $4)', [WS, '  ', '', 'Europe/London']), /display_name_invalid/)
  await assert.rejects(as(U.client, 'select public.save_profile($1, $2, $3, $4)', [WS, 'Rae', 'Mine now', 'Europe/London']), /forbidden/)
  await assert.rejects(as(U.coach, 'select public.save_profile($1, $2, $3, $4)', [WS, 'Sam', 'x', 'Europe/London'], 'aal1'), /forbidden/)
  await assert.rejects(as(U.other, 'select public.save_profile($1, $2, $3, $4)', [WS, 'Sam', 'x', 'Europe/London']), /forbidden/)
  // A blank business name clears it, so clients see the workspace name again.
  await as(U.coach, 'select public.save_profile($1, $2, $3, $4)', [WS, 'Sam Carter', '   ', 'Europe/London'])
  w = await ws()
  assert.equal(w.business_name, null)
  assert.equal(w.time_zone, 'Europe/London')
})

test('settings cannot be changed by writing to the table directly', async () => {
  await assert.rejects(as(U.coach, "update public.workspaces set time_zone = 'Nowhere/Land' where id = $1", [WS]), /permission denied/)
})

test('branding autosaves with a revision so two tabs cannot silently overwrite each other', async () => {
  const start = (await ws()).brand_revision
  const r1 = await brand(U.coach, { brand_color: '#1e3a8a' }, start)
  assert.equal(r1, start + 1)
  const r2 = await brand(U.coach, { dark_accent: '#93c5fd', invite_reply_to: true, invite_theme: 'plain', brand_on_dashboard: true }, r1)
  let w = await ws()
  assert.deepEqual([w.brand_color, w.dark_accent, w.invite_reply_to, w.invite_theme, w.brand_on_dashboard, w.brand_revision], ['#1e3a8a', '#93c5fd', true, 'plain', true, r2])
  // A second tab still on the old revision is refused and nothing changes.
  await assert.rejects(brand(U.coach, { brand_color: '#be123c' }, r1), /branding_conflict/)
  assert.equal((await ws()).brand_color, '#1e3a8a')
  // Clearing the dark accent goes back to the worked-out shade.
  await brand(U.coach, { dark_accent: null }, r2)
  w = await ws()
  assert.equal(w.dark_accent, null)
})

test('bad values and unknown keys are refused', async () => {
  const rev = (await ws()).brand_revision
  for (const bad of [{ brand_color: 'red' }, { brand_color: '#1E3A8A' }, { dark_accent: '#12345' }, { brand_on_dashboard: 'yes' },
    { invite_theme: 'neon' }, { logo: 'x' }, {}]) {
    await assert.rejects(brand(U.coach, bad, rev), /branding_invalid/, JSON.stringify(bad))
  }
  await assert.rejects(brand(U.client, { brand_color: '#000000' }, rev), /forbidden/)
  await assert.rejects(brand(U.other, { brand_color: '#000000' }, rev), /forbidden/)
  assert.equal((await ws()).brand_revision, rev)
})

test('members can read their coaches\' names; other workspaces cannot', async () => {
  const mine = await as(U.client, 'select display_name, role::text, current from public.coach_names($1)', [WS])
  assert.deepEqual(mine, [{ display_name: 'Sam Carter', role: 'owner', current: true }])
  assert.equal((await as(U.outsider, 'select * from public.coach_names($1)', [WS])).length, 0)
  assert.equal((await as(U.other, 'select * from public.coach_names($1)', [WS])).length, 0)
})

test('the owner sets workspace units', async () => {
  await as(U.coach, "select public.save_preferences($1, 'imperial')", [WS])
  assert.equal((await ws()).units, 'imperial')
  await assert.rejects(as(U.client, "select public.save_preferences($1, 'metric')", [WS]), /forbidden/)
  await as(U.coach, "select public.save_preferences($1, 'metric')", [WS])
})
