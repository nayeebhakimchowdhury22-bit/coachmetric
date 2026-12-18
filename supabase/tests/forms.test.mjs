// CM05/CM06 check-in form builder against a real, disposable Postgres. Invented names only.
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

const U = {}
let WS, WX, lastWeek
const saveForm = (u, qs, name = 'Coach form', ws = WS) => as(u, 'select public.save_checkin_form($1, $2, $3::jsonb) id', [ws, name, JSON.stringify(qs)]).then((r) => r[0].id)
const publish = (u, ws = WS) => as(u, 'select public.publish_checkin_form($1) v', [ws]).then((r) => r[0].v)
const submit = (u, week, answers, ws = WS) => as(u, 'select public.submit_weekly_checkin($1, $2, $3) id', [ws, week, JSON.stringify(answers)]).then((r) => r[0].id)
const FORM = [
  { key: 'mood', prompt: 'How was your week overall?', kind: 'choice', options: ['Great', 'Okay', 'Hard'] },
  { key: 'wins', prompt: 'Which went well?', kind: 'multi', options: ['Training', 'Sleep', 'Food', 'Steps'], required: false },
  { key: 'plan', prompt: 'Did you follow the plan?', kind: 'yesno' },
  { key: 'energy', prompt: 'Energy, 1 to 5', kind: 'scale5' },
  { key: 'effort', prompt: 'Effort, 1 to 10', kind: 'scale10' },
  { key: 'water', prompt: 'Average litres of water a day', kind: 'number', min: 0, max: 10, unit: 'L' },
]

before(async () => {
  for (const k of ['coach', 'other', 'c1', 'c2', 'x1']) {
    U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `fm-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Form Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Form Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const [ws, k, n] of [[WS, 'c1', 'Wren Test'], [WS, 'c2', 'Xan Test'], [WX, 'x1', 'Yael Test']]) {
    const mid = await member(ws, U[k], 'client')
    await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now())', [ws, mid, n])
  }
  const today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
  const [y, m, d] = today.split('-').map(Number)
  lastWeek = addDays(today, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) - 7)
})
after(() => pool.end())

test('the built-in form is used until the coach publishes one', async () => {
  const builtIn = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  assert.equal((await as(U.c1, 'select public.active_checkin_form($1) f', [WS]))[0].f, builtIn)
  // Someone outside the workspace learns nothing.
  assert.equal((await as(U.other, 'select public.active_checkin_form($1) f', [WS]))[0].f, null)
})

test('the coach saves a draft that only they can see, then publishes it', async () => {
  const d = await saveForm(U.coach, FORM)
  assert.equal(await saveForm(U.coach, FORM, 'Coach form v1'), d) // one draft, saved again
  assert.equal((await as(U.c1, 'select * from public.questionnaires where id = $1', [d])).length, 0)
  assert.equal((await as(U.other, 'select * from public.questionnaire_questions where questionnaire_id = $1', [d])).length, 0)
  assert.equal((await as(U.coach, 'select * from public.questionnaire_questions where questionnaire_id = $1', [d])).length, 6)
  const yes = await as(U.coach, "select key, label from public.questionnaire_options where questionnaire_id = $1 and question_key = 'plan' order by position", [d])
  assert.deepEqual(yes.map((o) => o.key), ['yes', 'no'])
  await assert.rejects(publish(U.c1), /forbidden/)
  await assert.rejects(publish(U.other), /forbidden/)
  assert.equal(await publish(U.coach), 1)
  assert.equal((await as(U.c1, 'select public.active_checkin_form($1) f', [WS]))[0].f, d)
  assert.equal((await as(U.c1, 'select * from public.questionnaire_questions where questionnaire_id = $1', [d])).length, 6)
  await assert.rejects(publish(U.coach), /form_no_draft/)
  // The other workspace still uses the built-in form.
  assert.notEqual((await as(U.x1, 'select public.active_checkin_form($1) f', [WX]))[0].f, d)
})

test('bad forms are refused', async () => {
  await assert.rejects(saveForm(U.coach, []), /form_questions_invalid/)
  await assert.rejects(saveForm(U.coach, [{ prompt: 'x', kind: 'essay' }]), /form_questions_invalid/)
  await assert.rejects(saveForm(U.coach, [{ prompt: '', kind: 'yesno' }]), /form_questions_invalid/)
  await assert.rejects(saveForm(U.coach, [{ prompt: 'x', kind: 'choice', options: ['Only one'] }]), /form_options_invalid/)
  await assert.rejects(saveForm(U.coach, [{ prompt: 'x', kind: 'choice', options: ['Same', 'same'] }]), /form_options_invalid/)
  await assert.rejects(saveForm(U.coach, [{ prompt: 'x', kind: 'number', min: 5, max: 5 }]), /form_number_invalid/)
  await assert.rejects(saveForm(U.coach, [{ prompt: 'x', kind: 'yesno', required: false }]), /form_needs_required/)
  await assert.rejects(saveForm(U.coach, [{ key: 'a_b', prompt: 'x', kind: 'yesno' }, { key: 'a_b', prompt: 'y', kind: 'yesno' }]), /form_questions_invalid/)
  await assert.rejects(saveForm(U.coach, Array.from({ length: 16 }, () => ({ prompt: 'x', kind: 'yesno' }))), /form_questions_invalid/)
  await assert.rejects(saveForm(U.coach, [{ prompt: 'x', kind: 'yesno' }], ''), /form_name_invalid/)
  await assert.rejects(saveForm(U.other, FORM, 'x', WS), /forbidden/)
  await as(U.coach, 'select public.discard_checkin_form_draft($1)', [WS])
})

test('answers are checked by field type and stored typed', async () => {
  const good = { mood: 'o2', wins: ['o1', 'o3'], plan: 'yes', energy: 4, effort: 7, water: 2.5 }
  for (const [bad, re] of [
    [{ ...good, mood: 'o9' }, /answers_invalid/],
    [{ ...good, wins: ['o1', 'o1'] }, /answers_invalid/],
    [{ ...good, plan: true }, /answers_invalid/],
    [{ ...good, energy: 6 }, /value_out_of_range/],
    [{ ...good, effort: 7.5 }, /value_out_of_range/],
    [{ ...good, water: 11 }, /value_out_of_range/],
    [{ ...good, water: '2' }, /answers_invalid/],
    [{ ...good, unknown: 1 }, /answers_invalid/],
    [(({ energy, ...r }) => r)(good), /answers_incomplete/],
  ]) await assert.rejects(submit(U.c1, lastWeek, bad), re)
  // The optional question may be left out.
  const cid = await submit(U.c2, lastWeek, (({ wins, ...r }) => r)(good))
  assert.equal((await su('select count(*)::int n from public.checkin_answers where checkin_id = $1', [cid])).rows[0].n, 5)
  const c1 = await submit(U.c1, lastWeek, good)
  const rows = (await su('select question_key k, option_key o, option_keys m, num_value::float n from public.checkin_answers where checkin_id = $1 order by question_key', [c1])).rows
  assert.deepEqual(rows.find((r) => r.k === 'wins').m, ['o1', 'o3'])
  assert.equal(rows.find((r) => r.k === 'water').n, 2.5)
  assert.equal(rows.find((r) => r.k === 'plan').o, 'yes')
})

test('publishing a new version keeps old check-ins on the questions they answered', async () => {
  const old = (await su('select questionnaire_id q from public.weekly_checkins where workspace_id = $1 limit 1', [WS])).rows[0].q
  await saveForm(U.coach, [{ key: 'mood', prompt: 'One word for your week?', kind: 'choice', options: ['Up', 'Down'] }], 'Short form')
  assert.equal(await publish(U.coach), 2)
  assert.equal((await su('select status from public.questionnaires where id = $1', [old])).rows[0].status, 'retired')
  // The client still reads the retired version for their old check-in.
  assert.equal((await as(U.c1, 'select prompt from public.questionnaire_questions where questionnaire_id = $1 and key = $2', [old, 'water']))[0].prompt, 'Average litres of water a day')
  // Export shows the client's answers with the question wording.
  const ex = (await as(U.c1, 'select public.export_my_data($1) e', [WS]))[0].e
  const ans = ex.checkins[0].answers
  assert.deepEqual(ans.find((a) => a.question === 'Which went well?').answer, ['Training', 'Food'])
  assert.equal(ans.find((a) => a.question === 'Average litres of water a day').answer, 2.5)
  assert.equal(ex.checkins[0].form.version, 1)
})

// ---------- CM04 intake ----------
const submitIntake = (u, answers, ws = WS) => as(u, 'select public.submit_intake($1, $2) id', [ws, JSON.stringify(answers)]).then((r) => r[0].id)

test('intake uses the built-in form, checks answers, and is sent once', async () => {
  const f = (await as(U.c1, 'select public.active_intake_form($1) f', [WS]))[0].f
  const builtIn = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'intake'")).rows[0].id
  assert.equal(f, builtIn)
  // Check-in and intake forms never mix.
  assert.notEqual((await as(U.c1, 'select public.active_checkin_form($1) f', [WS]))[0].f, f)
  const good = { goal_main: 'o2', experience: 'o3', days_free: 4, session_len: 'o3', equipment: ['o1', 'o4'], confidence: 4 }
  await assert.rejects(submitIntake(U.c1, { ...good, days_free: 8 }), /value_out_of_range/)
  await assert.rejects(submitIntake(U.c1, (({ goal_main, ...r }) => r)(good)), /answers_incomplete/)
  await assert.rejects(submitIntake(U.c1, { ...good, extra: 1 }), /answers_invalid/)
  await submitIntake(U.c1, good)
  await assert.rejects(submitIntake(U.c1, good), /intake_already_sent/)
  assert.equal((await as(U.coach, 'select * from public.intake_answers')).length, 6)
  assert.equal((await as(U.c2, 'select * from public.intake_answers')).length, 0)
  assert.equal((await as(U.other, 'select * from public.intake_submissions')).length, 0)
  await assert.rejects(submitIntake(U.coach, good), /forbidden/)
})

test('the coach can publish their own intake without touching the check-in form', async () => {
  const checkinBefore = (await as(U.c2, 'select public.active_checkin_form($1) f', [WS]))[0].f
  await as(U.coach, "select public.save_form($1, 'intake', 'Welcome questions', $2::jsonb)", [WS, JSON.stringify([{ key: 'goal_main', prompt: 'Main goal?', kind: 'choice', options: ['Strength', 'Fitness'] }])])
  assert.equal((await as(U.coach, "select public.publish_form($1, 'intake') v", [WS]))[0].v, 1)
  assert.equal((await as(U.c2, 'select public.active_checkin_form($1) f', [WS]))[0].f, checkinBefore)
  await submitIntake(U.c2, { goal_main: 'o1' })
  const ex = (await as(U.c1, 'select public.export_my_data($1) e', [WS]))[0].e
  assert.deepEqual(ex.intake.answers.find((a) => a.question.startsWith('What can you train')).answer, ['A full gym', 'Bodyweight only'])
  assert.ok(Array.isArray(ex.checkins) && Array.isArray(ex.actions))
})
