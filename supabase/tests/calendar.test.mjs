// CM21 calendar against a real, disposable Postgres. Invented names only.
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
const dow = (iso) => (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1
const nextDow = (from, d) => addDays(from, (d - dow(from) + 7) % 7)

const U = {}, C = {}, S = {}
let WS, WX, today, pa
const sessions = (u, client, from, to) => as(u, 'select session_name, to_char(original_date, \'YYYY-MM-DD\') original_date, to_char(local_date, \'YYYY-MM-DD\') local_date, to_char(local_time, \'HH24:MI\') local_time, starts_at, remind_at, moved, rule_id from public.calendar_sessions($1, $2, $3, $4)', [WS, client, from, to])
const plan = (slots, effective = today) => as(U.coach, 'select public.set_training_schedule($1, $2, $3::jsonb) n', [C.c1, effective, JSON.stringify(slots)])
const move = (rule, on, to, time, scope, apply) => as(U.coach, "select to_char(original_date, 'YYYY-MM-DD') o, to_char(from_date, 'YYYY-MM-DD') f, to_char(to_date, 'YYYY-MM-DD') t, to_char(to_time, 'HH24:MI') tt from public.move_session($1, $2, $3, $4, $5, $6)", [rule, on, to, time, scope, apply])

before(async () => {
  for (const k of ['coach', 'other', 'c1', 'c2']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `cal-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name, time_zone) values ('Calendar Coaching', 'Europe/London') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Calendar Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const [k, n] of [['c1', 'Mo Test'], ['c2', 'Ned Test']]) {
    const mid = await member(WS, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, mid, n])).rows[0].id
  }
  today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
  const p = (await su("insert into public.programmes (workspace_id, name) values ($1, 'Two day') returning id", [WS])).rows[0].id
  const v = (await su('insert into public.programme_versions (workspace_id, programme_id, version) values ($1, $2, 1) returning id', [WS, p])).rows[0].id
  for (const [pos, name] of [[1, 'Upper A'], [2, 'Lower A']]) S[name] = (await su('insert into public.programme_sessions (workspace_id, version_id, position, name) values ($1,$2,$3,$4) returning id', [WS, v, pos, name])).rows[0].id
  await su('update public.programme_versions set published_at = now() where id = $1', [v])
  pa = (await su('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1,$2,$3,$4) returning id', [WS, C.c1, v, addDays(today, -30)])).rows[0].id
})
after(() => pool.end())

test('clock changes: a missing time moves to the next valid instant; a repeated time uses the first', async () => {
  const r = (await su("select app.local_instant('2027-03-28', '01:30', 'Europe/London') gap, app.local_instant('2027-10-31', '01:30', 'Europe/London') rep, app.local_instant('2027-03-29', '07:00', 'Europe/London') bst, app.local_instant('2027-03-22', '07:00', 'Europe/London') gmt")).rows[0]
  assert.equal(r.gap.toISOString(), '2027-03-28T01:00:00.000Z') // 02:00 BST, the first minute after the gap
  assert.equal(r.rep.toISOString(), '2027-10-31T00:30:00.000Z') // 01:30 BST, not 01:30 GMT
  assert.equal(r.bst.toISOString(), '2027-03-29T06:00:00.000Z')
  assert.equal(r.gmt.toISOString(), '2027-03-22T07:00:00.000Z')
})

test('a weekly plan generates sessions by calendar date; a new plan keeps past weeks as they were', async () => {
  assert.equal((await plan([{ session: S['Upper A'], weekday: 1, time: '07:00' }, { session: S['Lower A'], weekday: 4, time: '18:30' }]))[0].n, 2)
  const mon = nextDow(addDays(today, 1), 1)
  const list = await sessions(U.coach, C.c1, mon, addDays(mon, 13))
  assert.deepEqual(list.map((s) => [s.session_name, s.local_date, s.local_time]), [
    ['Upper A', mon, '07:00'], ['Lower A', addDays(mon, 3), '18:30'], ['Upper A', addDays(mon, 7), '07:00'], ['Lower A', addDays(mon, 10), '18:30']])
  assert.equal(list[0].remind_at.getTime(), list[0].starts_at.getTime() - 3600000) // one reminder, an hour before
  // The client sees their own plan; another client and another workspace see nothing.
  assert.equal((await sessions(U.c1, C.c1, mon, addDays(mon, 6))).length, 2)
  assert.equal((await sessions(U.c2, C.c1, mon, addDays(mon, 6))).length, 0)
  assert.equal((await as(U.other, 'select count(*)::int n from public.calendar_sessions($1, null, $2, $3)', [WS, mon, addDays(mon, 6)]))[0].n, 0)
  assert.equal((await as(U.other, 'select count(*)::int n from public.session_rules'))[0].n, 0)
  await assert.rejects(as(U.c1, 'select public.set_training_schedule($1, $2, $3::jsonb)', [C.c1, today, '[]']), /not_found/)
  await assert.rejects(plan([{ session: S['Upper A'], weekday: 8, time: '07:00' }]), /schedule_invalid/)
  await assert.rejects(plan([{ session: S['Upper A'], weekday: 1, time: '07:00' }], addDays(today, -1)), /schedule_date_invalid/)
  await assert.rejects(as(U.coach, 'select public.calendar_sessions($1, null, $2, $3)', [WS, today, addDays(today, 70)]), /calendar_range_invalid/)
  // A changed plan from next Monday: this week is untouched, earlier rules end the day before.
  await plan([{ session: S['Upper A'], weekday: 2, time: '06:15' }], mon)
  const after = await sessions(U.coach, C.c1, addDays(mon, -7), addDays(mon, 6))
  assert.ok(after.every((s) => s.local_date < mon ? s.local_time !== '06:15' : s.local_time === '06:15'))
  assert.equal((await su('select count(*)::int n from public.session_rules where client_id = $1 and valid_to = $2', [C.c1, addDays(mon, -1)])).rows[0].n, 2)
})

test('moving one session previews first, keeps its identity and one reminder; moving back clears it', async () => {
  const tue = nextDow(addDays(today, 7), 2)
  const [s] = (await sessions(U.coach, C.c1, tue, tue))
  const preview = await move(s.rule_id, tue, addDays(tue, 1), '19:00', 'one', false)
  assert.deepEqual(preview, [{ o: tue, f: tue, t: addDays(tue, 1), tt: '19:00' }])
  assert.equal((await su('select count(*)::int n from public.session_moves where rule_id = $1', [s.rule_id])).rows[0].n, 0) // a preview writes nothing
  await move(s.rule_id, tue, addDays(tue, 1), '19:00', 'one', true)
  const wk = await sessions(U.coach, C.c1, tue, addDays(tue, 6))
  assert.deepEqual(wk.map((x) => [x.original_date, x.local_date, x.local_time, x.moved]), [[tue, addDays(tue, 1), '19:00', true]])
  await move(s.rule_id, tue, tue, '06:15', 'one', true)
  assert.equal((await su('select count(*)::int n from public.session_moves where rule_id = $1', [s.rule_id])).rows[0].n, 0)
  await assert.rejects(move(s.rule_id, tue, addDays(today, -1), '06:15', 'one', true), /move_invalid/)
  await assert.rejects(move(s.rule_id, addDays(tue, 1), addDays(tue, 2), '06:15', 'one', true), /session_not_found/)
  await assert.rejects(as(U.other, 'select * from public.move_session($1, $2, $3, $4, $5, true)', [s.rule_id, tue, tue, '08:00', 'one']), /not_found/)
})

test('moving this and later sessions shifts the pattern from that date only', async () => {
  const tue = nextDow(addDays(today, 14), 2)
  const [s] = await sessions(U.coach, C.c1, tue, tue)
  const preview = await move(s.rule_id, tue, addDays(tue, 2), '17:00', 'future', false)
  assert.equal(preview.length, 8)
  assert.deepEqual(preview.slice(0, 2), [{ o: tue, f: tue, t: addDays(tue, 2), tt: '17:00' }, { o: addDays(tue, 7), f: addDays(tue, 7), t: addDays(tue, 9), tt: '17:00' }])
  await move(s.rule_id, tue, addDays(tue, 2), '17:00', 'future', true)
  const list = await sessions(U.coach, C.c1, addDays(tue, -7), addDays(tue, 13))
  assert.deepEqual(list.map((x) => [x.local_date, x.local_time]), [[addDays(tue, -7), '06:15'], [addDays(tue, 2), '17:00'], [addDays(tue, 9), '17:00']])
})

test('spec check: moving one session across a clock change keeps the local time and one reminder', async () => {
  // Mondays at 07:00 from March 2027. Move 22 March (GMT) to 29 March (BST, the day after the change).
  const mid = (await su("select id from public.memberships where workspace_id = $1 and role = 'owner'", [WS])).rows[0].id
  const r = (await su("insert into public.session_rules (workspace_id, client_id, assignment_id, session_id, weekday, local_time, time_zone, valid_from, valid_to, created_by) values ($1,$2,$3,$4,1,'07:00','Europe/London','2027-03-15','2027-04-30',$5) returning id", [WS, C.c1, pa, S['Lower A'], mid])).rows[0].id
  await move(r, '2027-03-22', '2027-03-29', '07:00', 'one', true)
  const rows = (await su("select to_char(original_date, 'YYYY-MM-DD') o, to_char(local_date, 'YYYY-MM-DD') d, to_char(local_time, 'HH24:MI') t, starts_at, remind_at from app.session_occurrences($1, '2027-03-15', '2027-04-05') where rule_id = $2 order by starts_at, original_date", [C.c1, r])).rows
  const moved = rows.filter((x) => x.o === '2027-03-22')
  assert.equal(moved.length, 1)                                                  // one session, so one reminder
  assert.deepEqual([moved[0].d, moved[0].t], ['2027-03-29', '07:00'])            // same wall-clock time
  assert.equal(moved[0].starts_at.toISOString(), '2027-03-29T06:00:00.000Z')     // 07:00 BST
  assert.equal(moved[0].remind_at.toISOString(), '2027-03-29T05:00:00.000Z')
  assert.ok(!rows.some((x) => x.d === '2027-03-22'))                             // nothing left on the old date
  assert.equal(rows.filter((x) => x.d === '2027-03-15')[0].starts_at.toISOString(), '2027-03-15T07:00:00.000Z') // 07:00 GMT
  const { e } = (await su('select app.client_export($1) e', [C.c1])).rows[0]
  assert.ok(e.training_plan.some((p) => p.moved.some((m) => m.planned === '2027-03-22' && m.moved_to === '2027-03-29')))
})
