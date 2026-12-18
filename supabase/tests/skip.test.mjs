// CM07 skip requests against a real, disposable Postgres. Invented names only.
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
let WS, WX, thisWeek, lastWeek
const ask = (u, week, reason = 'travel') => as(u, 'select public.request_checkin_skip($1, $2, $3) id', [WS, week, reason]).then((r) => r[0].id)

before(async () => {
  for (const k of ['coach', 'other', 'c1', 'c2']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `sk-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Skip Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Skip Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const [k, n] of [['c1', 'Uma Test'], ['c2', 'Vic Test']]) {
    const mid = await member(WS, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, mid, n])).rows[0].id
  }
  const today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
  const [y, m, d] = today.split('-').map(Number)
  thisWeek = addDays(today, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7)); lastWeek = addDays(thisWeek, -7)
})
after(() => pool.end())

test('a client asks to skip, can withdraw and ask again, and only for open weeks', async () => {
  const r = await ask(U.c1, lastWeek)
  await assert.rejects(ask(U.c1, lastWeek), /skip_already_requested/)
  await assert.rejects(ask(U.c1, addDays(lastWeek, -7)), /week_out_of_window/)
  await assert.rejects(ask(U.c1, addDays(thisWeek, 7)), /week_out_of_window/)
  await assert.rejects(ask(U.c1, thisWeek, 'my own words'), /skip_reason_invalid/)
  await as(U.c1, 'select public.withdraw_checkin_skip($1)', [r])
  assert.equal(await ask(U.c1, lastWeek, 'illness'), r)
  const [row] = await as(U.c1, 'select status, reason from public.checkin_skip_requests where id = $1', [r])
  assert.deepEqual(row, { status: 'pending', reason: 'illness' })
  await assert.rejects(as(U.c2, 'select public.withdraw_checkin_skip($1)', [r]), /forbidden/)
})

test('the coach decides once; other people cannot', async () => {
  const [r] = await as(U.coach, "select id from public.checkin_skip_requests where status = 'pending'")
  await assert.rejects(as(U.c1, 'select public.decide_checkin_skip($1, true)', [r.id]), /forbidden/)
  await assert.rejects(as(U.other, 'select public.decide_checkin_skip($1, true)', [r.id]), /forbidden/)
  await assert.rejects(as(U.coach, 'select public.decide_checkin_skip($1, true)', [r.id], 'aal1'), /forbidden/)
  await as(U.coach, 'select public.decide_checkin_skip($1, true)', [r.id])
  await assert.rejects(as(U.coach, 'select public.decide_checkin_skip($1, false)', [r.id]), /request_closed/)
  await assert.rejects(ask(U.c1, lastWeek), /skip_already_requested/)
  await assert.rejects(as(U.c1, 'select public.withdraw_checkin_skip($1)', [r.id]), /request_closed/)
})

test('a submitted week cannot be skipped, and nobody else sees requests', async () => {
  const q = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  const opts = (await su('select distinct on (question_key) question_key, key from public.questionnaire_options where questionnaire_id = $1 order by question_key, position', [q])).rows
  await as(U.c2, 'select public.submit_weekly_checkin($1, $2, $3)', [WS, lastWeek, Object.fromEntries(opts.map((o) => [o.question_key, o.key]))])
  await assert.rejects(ask(U.c2, lastWeek), /already_submitted/)
  assert.equal((await as(U.c2, 'select * from public.checkin_skip_requests')).length, 0)
  assert.equal((await as(U.other, 'select * from public.checkin_skip_requests')).length, 0)
  await assert.rejects(as(U.c1, 'update public.checkin_skip_requests set status = $1', ['approved']), /permission denied/)
})

test('export lists skip requests and erasure removes them', async () => {
  const ex = (await as(U.c1, 'select public.export_my_data($1) e', [WS]))[0].e
  assert.equal(ex.skip_requests.length, 1)
  assert.ok(Array.isArray(ex.actions))
  await su("select app.erase_client($1, 'owner_erasure')", [C.c1])
  assert.equal((await su('select count(*)::int n from public.checkin_skip_requests where client_id = $1', [C.c1])).rows[0].n, 0)
})
