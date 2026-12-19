// CM15 habits against a real, disposable Postgres. Invented names only.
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
let WS, WX, today, owner
const habit = (name, kind, lo, hi, extra = {}) => as(U.coach, 'select public.save_habit($1, null, $2, $3, $4, $5, $6, $7, $8, $9, $10) id',
  [WS, name, kind, extra.unit ?? null, lo, hi, extra.perWeek ?? null, extra.tier ?? 'foundation', extra.cue ?? null, extra.metric ?? null]).then((r) => r[0].id)
const assign = (client, h, starts, extra = {}) => as(U.coach, 'select public.assign_habit($1, $2, $3, $4, $5, $6, $7) id',
  [client, h, starts, extra.ends ?? null, extra.lo ?? null, extra.hi ?? null, extra.perWeek ?? null]).then((r) => r[0].id)
// Past entries go straight in: the client can only log today or yesterday.
const seed = async (a, client, dates, value = 1) => { for (const d of dates) await su('insert into public.habit_entries (assignment_id, workspace_id, client_id, local_date, value) values ($1,$2,$3,$4,$5) on conflict (assignment_id, local_date) do update set value = excluded.value', [a, WS, client, d, value]) }
const progress = (u, client) => as(u, 'select assignment_id, tier, successes, opportunities, met, unlocked from public.habit_progress($1)', [client])

before(async () => {
  for (const k of ['coach', 'other', 'c1', 'c2', 'c3', 'c4']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `hb-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Habit Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Habit Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  owner = await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const [k, n] of [['c1', 'Ida Test'], ['c2', 'Jo Test'], ['c3', 'Kit Test'], ['c4', 'Lee Test']]) {
    const mid = await member(WS, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, mid, n])).rows[0].id
  }
  today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
})
after(() => pool.end())

test('rules are checked for each kind', async () => {
  await assert.rejects(habit('Bad yes', 'yesno', 1, null), /habit_rule_invalid/)
  await assert.rejects(habit('Bad number', 'number', null, null), /habit_rule_invalid/)
  await assert.rejects(habit('Bad scale', 'scale', 0, 11), /habit_rule_invalid/)
  await assert.rejects(habit('Bad time', 'time', 600, null), /habit_rule_invalid/)
  await assert.rejects(habit('Bad week', 'yesno', null, null, { perWeek: 8 }), /habit_fields_invalid/)
  await assert.rejects(as(U.c1, "select public.save_habit($1, null, 'x', 'yesno', null, null, null, null, 'foundation', null, null)", [WS]), /forbidden/)
  assert.ok(await habit('Walk after dinner', 'yesno', null, null, { cue: 'Shoes by the door.' }))
  await assert.rejects(habit('walk after DINNER', 'yesno', null, null), /habit_name_taken/)
})

test('a time window can cross midnight', async () => {
  const [{ a, b, c }] = (await su("select app.habit_success('time', 1350, 360, 1380) a, app.habit_success('time', 1350, 360, 300) b, app.habit_success('time', 1350, 360, 720) c")).rows
  assert.deepEqual([a, b, c], [true, true, false])
})

test('Foundation reaches 75% on its own unrounded ratio; Growth stays locked until then', async () => {
  const f = await habit('Lights out', 'time', 1350, 360) // 22:30 to 06:00
  const g = await habit('Ten minute stretch', 'yesno', null, null, { tier: 'growth' })
  const af = await assign(C.c1, f, addDays(today, -7))
  const ag = await assign(C.c1, g, addDays(today, -7))
  await assert.rejects(assign(C.c1, f, today), /habit_already_assigned/)
  // Started 20 days ago: 20 closed days. 14 successes = 70%, locked.
  await su('update public.habit_assignments set starts_on = $2 where id = $1', [af, addDays(today, -20)])
  await seed(af, C.c1, Array.from({ length: 14 }, (_, i) => addDays(today, -1 - i)), 1380)
  await seed(af, C.c1, [addDays(today, -16)], 720) // an entry outside the window: logged, but not a success
  let p = await progress(U.c1, C.c1)
  const pf = p.find((r) => r.assignment_id === af), pg = p.find((r) => r.assignment_id === ag)
  assert.deepEqual([pf.successes, pf.opportunities, pf.met, pf.unlocked, pg.unlocked], [14, 20, false, true, false])
  await assert.rejects(as(U.c1, 'select public.log_habit($1,$2,$3,1)', [WS, ag, today]), /habit_locked/)
  // 15 of 20 = exactly 75%: met, so Growth opens and can be logged.
  await seed(af, C.c1, [addDays(today, -15)], 1380)
  p = await progress(U.c1, C.c1)
  assert.deepEqual(p.filter((r) => r.assignment_id === af).map((r) => [r.successes, r.met]), [[15, true]])
  assert.equal(p.find((r) => r.assignment_id === ag).unlocked, true)
  assert.equal((await as(U.c1, 'select public.log_habit($1,$2,$3,1) ok', [WS, ag, today]))[0].ok, true)
})

test('15/20 and 14/20 stay locked (no pooling); correcting the second opens Growth and Mastery once, and a dip does not relock', async () => {
  const fa = await habit('Protein at breakfast', 'yesno', null, null)
  const fb = await habit('Walk after lunch', 'yesno', null, null)
  const gm = await habit('Plan tomorrow', 'yesno', null, null, { tier: 'mastery' })
  const a = await assign(C.c4, fa, addDays(today, -1)), b = await assign(C.c4, fb, addDays(today, -1)), m = await assign(C.c4, gm, addDays(today, -1))
  await su('update public.habit_assignments set starts_on = $2 where id = any($1)', [[a, b, m], addDays(today, -20)])
  await seed(a, C.c4, Array.from({ length: 15 }, (_, i) => addDays(today, -1 - i)))  // 15/20
  await seed(b, C.c4, Array.from({ length: 14 }, (_, i) => addDays(today, -2 - i)))  // 14/20
  await seed(b, C.c4, [addDays(today, -1)], 0)                                       // yesterday: not done
  let p = await progress(U.c4, C.c4)
  assert.deepEqual(p.map((r) => [r.successes, r.met, r.unlocked]).sort(), [[0, false, false], [14, false, true], [15, true, true]])
  const opened = () => su('select tier from public.habit_unlocks where client_id = $1 order by tier', [C.c4]).then((r) => r.rows.map((x) => x.tier))
  assert.deepEqual(await opened(), [])
  // The client corrects yesterday. Mastery opens on Foundation alone, with no Growth habit at all.
  assert.equal((await as(U.c4, 'select public.log_habit($1,$2,$3,1) ok', [WS, b, addDays(today, -1)]))[0].ok, true)
  assert.deepEqual(await opened(), ['growth', 'mastery'])
  p = await progress(U.coach, C.c4); await progress(U.c4, C.c4)
  assert.equal(p.find((r) => r.assignment_id === m).unlocked, true)
  assert.equal((await su('select count(*)::int n from public.habit_unlocks where client_id = $1', [C.c4])).rows[0].n, 2)
  // Foundation slips back below 75%: the tiers stay open.
  await su('delete from public.habit_entries where assignment_id = $1 and local_date >= $2', [a, addDays(today, -6)])
  p = await progress(U.c4, C.c4)
  assert.equal(p.find((r) => r.assignment_id === a).met, false)
  assert.equal(p.find((r) => r.assignment_id === m).unlocked, true)
  assert.equal((await as(U.c4, 'select public.log_habit($1,$2,$3,1) ok', [WS, m, today]))[0].ok, true)
  assert.equal((await as(U.other, 'select count(*)::int n from public.habit_unlocks'))[0].n, 0)
  assert.ok((await su('select app.client_export($1) e', [C.c4])).rows[0].e.habit_tiers_opened.length === 2)
})

test('one value per date however often it is sent; only today or yesterday; values match the kind', async () => {
  const h = await habit('Water bottles', 'number', 2, null, { unit: 'bottles' })
  const a = await assign(C.c2, h, addDays(today, -3))
  for (let i = 0; i < 3; i++) await as(U.c2, 'select public.log_habit($1,$2,$3,3)', [WS, a, today])
  assert.equal((await as(U.c2, 'select public.log_habit($1,$2,$3,1) ok', [WS, a, today]))[0].ok, false) // same-day correction
  assert.equal((await su('select count(*)::int n, max(value)::int v from public.habit_entries where assignment_id = $1', [a])).rows[0].n, 1)
  await as(U.c2, 'select public.log_habit($1,$2,$3,2)', [WS, a, addDays(today, -1)])
  await assert.rejects(as(U.c2, 'select public.log_habit($1,$2,$3,2)', [WS, a, addDays(today, -2)]), /date_out_of_window/)
  await assert.rejects(as(U.c2, 'select public.log_habit($1,$2,$3,-1)', [WS, a, today]), /habit_value_invalid/)
  await assert.rejects(as(U.c1, 'select public.log_habit($1,$2,$3,2)', [WS, a, today]), /not_found/)
})

test('N a week counts only full eligible weeks, capped at N; paused time is left out', async () => {
  const h = await habit('Mobility session', 'yesno', null, null, { perWeek: 3 })
  const a = await assign(C.c3, h, addDays(today, -7))
  await su('update public.habit_assignments set starts_on = $2 where id = $1', [a, addDays(today, -60)])
  const t = (from, to) => su('select * from app.habit_tally($1, $2, $3)', [a, from, to]).then((r) => r.rows[0])
  // Pick a Monday well inside the assignment; two full weeks.
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7
  const mon = addDays(today, -dow - 28)
  await seed(a, C.c3, [0, 1, 2, 3, 4].map((i) => addDays(mon, i))) // 5 in week 1: capped at 3
  await seed(a, C.c3, [7].map((i) => addDays(mon, i)))             // 1 in week 2
  assert.deepEqual(await t(mon, addDays(mon, 13)), { successes: 4, opportunities: 6 })
  assert.deepEqual(await t(addDays(mon, 1), addDays(mon, 13)), { successes: 1, opportunities: 3 }) // week 1 is not full
  await su('insert into public.habit_pauses (assignment_id, starts_on, ends_on) values ($1, $2, $3)', [a, addDays(mon, 8), addDays(mon, 9)])
  assert.deepEqual(await t(mon, addDays(mon, 13)), { successes: 3, opportunities: 3 }) // week 2 not wholly eligible
  // Coach pause and resume today.
  await as(U.coach, "select public.change_habit_assignment($1, 'pause')", [a])
  await assert.rejects(as(U.c3, 'select public.log_habit($1,$2,$3,1)', [WS, a, today]), /habit_paused/)
  await as(U.coach, "select public.change_habit_assignment($1, 'resume')", [a])
  assert.equal((await as(U.c3, 'select public.log_habit($1,$2,$3,1) ok', [WS, a, today]))[0].ok, true)
})

test('a habit linked to steps reads the steps already logged', async () => {
  const h = await habit('8,000 steps', 'number', 8000, null, { metric: 'steps' })
  const a = await assign(C.c2, h, addDays(today, -7))
  await su("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps',$3,9000), ($1,$2,'steps',$4,4000)", [WS, C.c2, addDays(today, -1), addDays(today, -2)])
  assert.deepEqual((await su('select * from app.habit_tally($1, $2, $3)', [a, addDays(today, -2), addDays(today, -1)])).rows[0], { successes: 1, opportunities: 2 })
  await assert.rejects(as(U.c2, 'select public.log_habit($1,$2,$3,9000)', [WS, a, today]), /habit_linked/)
})

test('Growth stays locked while Foundation lacks evidence; other workspaces see nothing', async () => {
  const [kit] = await progress(U.coach, C.c3)
  assert.equal(kit.tier, 'foundation')
  const g = (await as(U.coach, "select id from public.habits where name = 'Ten minute stretch'"))[0].id
  const mid = (await su("select id from public.memberships where workspace_id = $1 and role = 'owner'", [WS])).rows[0].id
  await su('insert into public.habit_assignments (workspace_id, client_id, habit_id, starts_on, set_by) values ($1,$2,$3,$4,$5)', [WS, C.c2, g, today, mid])
  const p = await progress(U.c2, C.c2)
  // c2's Foundation habits (water, steps) have too little history to reach 75%, so Growth stays locked.
  assert.equal(p.find((r) => r.tier === 'growth').unlocked, false)
  assert.equal((await as(U.other, 'select count(*)::int n from public.habits'))[0].n, 0)
  assert.equal((await as(U.other, 'select count(*)::int n from public.habit_entries'))[0].n, 0)
  assert.equal((await progress(U.other, C.c1)).length, 0)
  assert.equal((await progress(U.c2, C.c1)).length, 0)
  const { e } = (await su('select app.client_export($1) e', [C.c1])).rows[0]
  assert.ok(e.habits.length >= 2)
  void owner
})
