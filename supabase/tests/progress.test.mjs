// CM09 weight as typed and client phases, against a real, disposable Postgres. Invented names only.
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

const U = {}, C = {}
let WS, WX, today

before(async () => {
  for (const k of ['coach', 'other', 'c1', 'x1']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `pg-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Phase Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Phase Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const [k, ws, n] of [['c1', WS, 'Wren Test'], ['x1', WX, 'Xan Test']]) {
    const mid = await member(ws, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [ws, mid, n])).rows[0].id
  }
  await su("insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) values ($1, $2, 'weight', true)", [WS, C.c1])
  today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
})
after(() => pool.end())

const weigh = (u, date, v, unit, ver = null) => as(u, 'select * from public.save_weight($1, $2, $3, $4, $5)', [WS, date, v, unit, ver]).then((r) => r[0])

test('weight keeps what was typed; pounds become kilograms with 0.45359237', async () => {
  const r = await weigh(U.c1, today, 170.5, 'lb')
  assert.equal(r.outcome, 'saved')
  const [row] = await as(U.c1, "select value::text, raw_value::text, raw_unit from public.metric_observations where client_id = $1 and metric_key = 'weight' and local_date = $2", [C.c1, today])
  assert.deepEqual(row, { value: (Math.round(170.5 * 0.45359237 * 1000) / 1000).toString(), raw_value: '170.5', raw_unit: 'lb' })
  assert.equal((await weigh(U.c1, today, 170.5, 'lb', r.version)).outcome, 'unchanged')
  const s = await weigh(U.c1, addDays(today, -1), 77.3, 'kg')
  assert.equal(s.outcome, 'saved')
  await assert.rejects(weigh(U.c1, addDays(today, -2), 77, 'stone'), /unit_invalid/)
  await assert.rejects(weigh(U.c1, today, 171, 'lb', null), /conflict/)
  // Clearing removes the day, raw value and all.
  assert.equal((await weigh(U.c1, addDays(today, -1), null, null, s.version)).outcome, 'cleared')
})

test('only the owner sets phases; a new phase closes the open one the day before', async () => {
  const start = (u, client, starts, extra = {}) => as(u, 'select public.start_client_phase($1, $2, $3, $4, $5, $6) id',
    [client, extra.name ?? 'Cut', extra.goal ?? 'lose', starts, extra.rate === undefined ? 0.5 : extra.rate, extra.base === undefined ? 79.1 : extra.base]).then((r) => r[0].id)
  const p1 = await start(U.coach, C.c1, addDays(today, -60))
  await assert.rejects(start(U.c1, C.c1, today), /not_found/)
  await assert.rejects(start(U.other, C.c1, today), /not_found/)
  await assert.rejects(start(U.coach, C.c1, addDays(today, -70)), /phase_dates_invalid/)
  await assert.rejects(start(U.coach, C.c1, today, { goal: 'maintain' }), /phase_rate_invalid/)
  await assert.rejects(start(U.coach, C.c1, today, { rate: 3 }), /phase_rate_invalid/)
  await assert.rejects(start(U.coach, C.c1, today, { name: '  ' }), /phase_name_invalid/)
  const p2 = await start(U.coach, C.c1, today, { name: 'Maintain', goal: 'maintain', rate: null, base: null })
  const rows = await as(U.coach, 'select id, ends_on::text from public.client_phases where client_id = $1 order by starts_on', [C.c1])
  assert.deepEqual(rows, [{ id: p1, ends_on: addDays(today, -1) }, { id: p2, ends_on: null }])
  await as(U.coach, 'select public.end_client_phase($1, $2)', [C.c1, today])
  assert.equal((await as(U.coach, 'select count(*)::int n from public.client_phases where client_id = $1 and ends_on is null', [C.c1]))[0].n, 0)
})

test('the client reads their own phases; another workspace sees none', async () => {
  assert.ok((await as(U.c1, 'select count(*)::int n from public.client_phases'))[0].n >= 2)
  assert.equal((await as(U.other, 'select count(*)::int n from public.client_phases'))[0].n, 0)
  assert.equal((await as(U.x1, 'select count(*)::int n from public.client_phases'))[0].n, 0)
  await assert.rejects(as(U.coach, "insert into public.client_phases (workspace_id, client_id, name, goal, starts_on, set_by) values ($1, $2, 'x', 'lose', now(), $1)", [WS, C.c1]), /permission denied/)
})

test('export lists phases and weight as typed', async () => {
  const { e } = (await su('select app.client_export($1) e', [C.c1])).rows[0]
  assert.ok(e.phases.length >= 2)
  assert.deepEqual(e.weight_as_entered.map((w) => [w.value, w.unit]), [[170.5, 'lb']])
  assert.ok(e.intake === null || typeof e.intake === 'object') // earlier sections still there
})
