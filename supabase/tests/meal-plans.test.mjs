// Nutrition Planning (meal plans and the daily Yes/No answer) against a real, disposable Postgres. Invented names only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()
async function as(user, sql, params = []) {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal: 'aal2' })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const U = {}, C = {}
let WS, WX, TODAY
const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
const user = async (k) => { U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `mp-${k}@example.com`]) }
async function client(key, name, ws) {
  await user(key)
  C[key] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [ws, await member(ws, U[key], 'client'), name])).rows[0].id
}
const M = (kcal, foods = null) => ({ foods, protein_g: 30, carbs_g: 40.5, fat_g: 10, kcal })
const plan = (who, client, type, meals) => as(who, 'select public.set_meal_plan($1, $2, $3::jsonb)', [client, type, meals === null ? null : JSON.stringify(meals)])
// yes: one answer per meal, or a single true/false for a one-meal day.
const answer = (who, type, yes, comment = null, date = TODAY, ws = WS) => as(who, 'select public.save_meal_adherence($1, $2, $3, $4, $5)', [ws, date, type, Array.isArray(yes) || yes === null ? yes : [yes], comment])
const plans = (who) => as(who, 'select day_type, meals, starts_on::text s, ends_on::text e from public.meal_plans where client_id = $1 order by day_type, starts_on', [C.c1])
const answers = (who) => as(who, 'select local_date::text d, day_type, adhered, meals_kept, comment, meals from public.meal_adherence where client_id = $1 order by local_date', [C.c1])
const plus = (n) => new Date(Date.parse(TODAY + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)

before(async () => {
  await user('coach'); await user('other')
  WS = (await su("insert into public.workspaces (name) values ('Plan Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Plan Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  await client('c1', 'Ada Plan', WS); await client('c2', 'Bo Plan', WS); await client('x1', 'Cy Elsewhere', WX)
  TODAY = (await su('select app.local_today($1)::text d', [WS])).rows[0].d
})
after(() => pool.end())

test('the coach sets each kind of day; only that client and the owner can read it', async () => {
  await plan(U.coach, C.c1, 'training', [M(400, 'Oats'), M(600)])
  await plan(U.coach, C.c1, 'rest', [M(350)])
  assert.deepEqual((await plans(U.c1)).map((p) => [p.day_type, p.meals.length, p.s, p.e]), [['rest', 1, TODAY, null], ['training', 2, TODAY, null]])
  assert.equal((await plans(U.coach)).length, 2)
  assert.equal((await plans(U.c2)).length, 0)
  assert.equal((await plans(U.other)).length, 0)
  for (const who of [U.c1, U.other]) await assert.rejects(plan(who, C.c1, 'rest', [M(1)]), /forbidden/)
  await assert.rejects(as(U.coach, "update public.meal_plans set day_type = 'rest'"), /permission denied/)
})

test('bad meals are refused', async () => {
  const bad = [[{ ...M(1), kcal: -1 }], [{ ...M(1), protein_g: 501 }], [{ ...M(1), fat_g: null }], [{ ...M(1), kcal: '9' }], [{ ...M(1), extra: 1 }],
    [M(1, 'x'.repeat(501))], [{ foods: 'No numbers' }], ['meal'], { a: 1 }, Array(13).fill(M(1))]
  for (const b of bad) await assert.rejects(plan(U.coach, C.c1, 'training', b), /meal_plan_invalid/, JSON.stringify(b).slice(0, 60))
  await assert.rejects(plan(U.coach, C.c1, 'holiday', [M(1)]), /meal_plan_invalid/)
  assert.equal((await plans(U.c1)).find((p) => p.day_type === 'training').meals.length, 2)
})

test('changing the plan keeps the meals earlier days had; removing it stops it', async () => {
  await su("update public.meal_plans set starts_on = starts_on - 5 where client_id = $1 and day_type = 'training'", [C.c1])
  await plan(U.coach, C.c1, 'training', [M(400, 'Oats'), M(600)]) // unchanged: nothing new is written
  assert.equal((await plans(U.c1)).length, 2)
  await plan(U.coach, C.c1, 'training', [M(500), M(600), M(700)])
  await plan(U.coach, C.c1, 'training', [M(510), M(600), M(700)]) // twice in a day replaces, it does not pile up
  const t = (await plans(U.c1)).filter((p) => p.day_type === 'training')
  assert.deepEqual(t.map((p) => [p.s, p.e, p.meals[0].kcal]), [[plus(-5), plus(-1), 400], [TODAY, null, 510]])
  await plan(U.coach, C.c1, 'rest', [])
  assert.equal((await plans(U.c1)).filter((p) => p.day_type === 'rest').length, 0)
})

test('the client answers Yes or No for each meal with a comment, once a day, and can change it', async () => {
  await answer(U.c1, 'training', [true, false, true], '  Missed meal 2, late meeting ')
  await answer(U.c1, 'training', [true, true], null, plus(-1))
  let a = await answers(U.coach)
  assert.deepEqual(a.map((x) => [x.d, x.adhered, x.meals_kept, x.meals[0].kcal]), [[plus(-1), true, [true, true], 400], [TODAY, false, [true, false, true], 510]])
  assert.equal(a[1].comment, 'Missed meal 2, late meeting')
  await answer(U.c1, 'training', [true, true, true], ' ')
  a = await answers(U.c1)
  assert.deepEqual([a.length, a[1].adhered, a[1].comment], [2, true, null])
  assert.equal((await answers(U.c2)).length, 0)
  assert.equal((await answers(U.other)).length, 0)
})

test('answers are checked: a real Yes or No, a day with meals, the 30-day window, the right person', async () => {
  await assert.rejects(answer(U.c1, 'training', null), /adherence_invalid/)
  await assert.rejects(answer(U.c1, 'training', []), /adherence_invalid/)
  await assert.rejects(answer(U.c1, 'training', [true, null, true]), /adherence_invalid/)
  for (const k of [[true, true], [true, true, true, true]]) await assert.rejects(answer(U.c1, 'training', k), /meals_changed/)
  await assert.rejects(answer(U.c1, 'training', true, 'x'.repeat(1001)), /adherence_invalid/)
  await assert.rejects(answer(U.c1, 'rest', true), /no_meal_plan/)
  await assert.rejects(answer(U.c1, 'training', true, null, plus(-6)), /no_meal_plan/)
  await assert.rejects(answer(U.c1, 'training', true, null, plus(1)), /date_out_of_window/)
  await assert.rejects(answer(U.c1, 'training', true, null, plus(-31)), /date_out_of_window/)
  await assert.rejects(answer(U.c2, 'training', true), /no_meal_plan/)
  for (const who of [U.coach, U.x1]) await assert.rejects(answer(who, 'training', true), /forbidden/)
})

test('an answer keeps the meals it was about when the plan changes, and can still be corrected', async () => {
  await plan(U.coach, C.c1, 'training', [M(999)])
  await answer(U.c1, 'training', [false, true, true], 'Changed my mind')
  assert.equal((await answers(U.c1))[1].meals[0].kcal, 510)
  await plan(U.coach, C.c1, 'training', null)
  await answer(U.c1, 'training', [true, true, true])
  assert.equal((await answers(U.c1))[1].adhered, true)
  await plan(U.coach, C.c1, 'rest', [M(350)])
  await answer(U.c1, 'rest', true) // it was a non-training day after all
  const a = (await answers(U.c1))[1]
  assert.deepEqual([a.day_type, a.meals[0].kcal, a.meals_kept], ['rest', 350, [true]])
})

test('an older whole-day answer is kept as it was, and answering again turns it into one per meal', async () => {
  const put = (kept, adhered) => su("insert into public.meal_adherence (workspace_id, client_id, local_date, day_type, adhered, meals_kept, meals) values ($1, $2, $3, 'training', $4, $5, $6)", [WS, C.c1, plus(-2), adhered, kept, JSON.stringify([M(400), M(600)])])
  for (const [k, a] of [[[true], true], [[true, null], true], [[true, false], true], [[true, true], false]]) await assert.rejects(put(k, a), /meal_adherence_kept_check/, JSON.stringify(k))
  await put(null, false)
  assert.deepEqual((await answers(U.coach)).find((x) => x.d === plus(-2)).meals_kept, null)
  await answer(U.c1, 'training', [true, false], null, plus(-2))
  assert.deepEqual((await answers(U.coach)).find((x) => x.d === plus(-2)).meals_kept, [true, false])
  await su('delete from public.meal_adherence where client_id = $1 and local_date = $2', [C.c1, plus(-2)])
})

test('an archived client is read-only for both sides', async () => {
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c1])
  await assert.rejects(plan(U.coach, C.c1, 'rest', [M(1)]), /forbidden/)
  await assert.rejects(answer(U.c1, 'rest', false), /forbidden/)
  await su('update public.client_profiles set archived_at = null where id = $1', [C.c1])
})

test('the data download includes plans and answers; erasing the client removes them', async () => {
  const { e } = (await su('select app.client_export($1) e', [C.c1])).rows[0]
  assert.ok(e.meal_plans.length >= 2 && e.meal_adherence.length === 2 && e.meal_adherence.every((a) => Array.isArray(a.meals_kept)))
  assert.ok('meals' in e && 'timed_sets' in e, 'earlier export sections are kept')
  await su("select app.erase_client($1, 'owner_erasure')", [C.c1])
  for (const t of ['meal_plans', 'meal_adherence']) assert.equal((await su(`select count(*)::int n from public.${t} where client_id = $1`, [C.c1])).rows[0].n, 0)
})
