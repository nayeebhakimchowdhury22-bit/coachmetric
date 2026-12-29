// Custom forms, free text, intake attachments, the nutrition switch and MyFitnessPal imports (migration 0052)
// against a real, disposable Postgres. Invented names only; nothing is sent anywhere.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()
async function asRole(role, claims, sql, params = []) {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query(`set local role ${role}`)
    if (claims) await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const as = (user, sql, params = []) => asRole('authenticated', { sub: user, aal: 'aal2' }, sql, params)
const one = async (user, sql, params) => Object.values((await as(user, sql, params))[0])[0]
const TOKEN = 'job-token-for-tests-only-0123456789abcdef'
const U = {}, C = {}
let WS, WX, today
const QS = [
  { key: 'story', prompt: 'Tell me about your week', kind: 'text' },
  { key: 'extra', prompt: 'Anything else?', kind: 'text', required: false },
  { key: 'pain', prompt: 'Any pain?', kind: 'yesno' },
]
const save = (u, form, name = 'Food diary', qs = QS, ws = WS) => one(u, 'select public.save_custom_form($1,$2,$3,$4::jsonb)', [ws, form, name, JSON.stringify(qs)])
const publish = (u, form, ws = WS) => one(u, 'select public.publish_custom_form($1,$2)', [ws, form])
const send = (u, form, clients, ws = WS) => one(u, 'select public.send_custom_form($1,$2,$3)', [ws, form, clients])
const answer = (u, req, a) => as(u, 'select public.submit_custom_form($1,$2,$3)', [WS, req, JSON.stringify(a)])
const requests = (u) => as(u, 'select id, client_id, questionnaire_id, answered_at from public.form_requests order by sent_at')
const box = (k, kind) => su('select status from public.email_outbox where user_id = $1 and kind = $2', [U[k], kind]).then((r) => r.rows.map((x) => x.status))
const claim = async () => {
  await su('update public.email_outbox set next_attempt_at = now() where workspace_id = $1', [WS])
  return (await asRole('anon', null, 'select * from public.job_claim_emails($1, 200)', [TOKEN])).filter((r) => r.workspace_id === WS)
}

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  for (const k of ['coach', 'other', 'c1', 'c2', 'c3', 'x1']) { U[k] = id(); await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `cf-${k}@example.com`]) }
  WS = (await su("insert into public.workspaces (name, business_name) values ('Custom', 'Peak Form') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Elsewhere') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner'); await member(WX, U.other, 'owner')
  for (const [ws, k] of [[WS, 'c1'], [WS, 'c2'], [WS, 'c3'], [WX, 'x1']]) {
    const mid = await member(ws, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [ws, mid, `Test ${k}`])).rows[0].id
  }
  today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
})
after(async () => { await su('delete from public.email_outbox where workspace_id = $1', [WS]); await pool.end() })

let F
test('a coach creates, publishes and sends a form; only the chosen client sees it', async () => {
  F = await save(U.coach, null)
  await assert.rejects(send(U.coach, F, [C.c1]), /form_not_published/)
  assert.equal(await publish(U.coach, F), 1)
  assert.equal((await as(U.c1, 'select id from public.questionnaires where form_id = $1', [F])).length, 0, 'not readable before it is sent')
  assert.equal(await send(U.coach, F, [C.c1, C.c1]), 1)
  assert.equal(await send(U.coach, F, [C.c1]), 0, 'sending again while unanswered does nothing')
  assert.equal((await as(U.c1, 'select id from public.questionnaires where form_id = $1', [F])).length, 1)
  for (const k of ['c2', 'x1', 'other']) {
    assert.equal((await as(U[k], 'select id from public.questionnaires where form_id = $1', [F])).length, 0, k)
    assert.equal((await requests(U[k])).length, 0, k)
  }
  assert.equal((await as(U.c1, "select 1 from public.notifications where kind = 'form_sent'")).length, 1)
  assert.deepEqual(await box('c1', 'form_sent'), ['queued'])
})

test('nobody else can edit, publish, send, withdraw or remove', async () => {
  for (const k of ['c1', 'other']) {
    await assert.rejects(save(U[k], F), /forbidden/)
    await assert.rejects(publish(U[k], F), /form_missing/)
    await assert.rejects(send(U[k], F, [C.c1]), /forbidden/)
    await assert.rejects(as(U[k], 'select public.archive_custom_form($1,$2)', [WS, F]), /forbidden/)
    await assert.rejects(as(U[k], 'select public.discard_custom_draft($1,$2)', [WS, F]), /forbidden/)
    await assert.rejects(as(U[k], 'select public.withdraw_form($1)', [(await requests(U.coach))[0].id]), /form_closed/)
  }
  // Another coach can't reach this form through their own business, nor send to this one's clients.
  await assert.rejects(save(U.other, F, 'x', QS, WX), /form_missing/)
  await assert.rejects(send(U.coach, F, [C.x1]), /form_clients_invalid/)
  await assert.rejects(as(U.c1, "insert into public.form_answers (workspace_id, request_id, questionnaire_id, question_key, text_value) values ($1,$2,$2,'story','x')", [WS, id()]), /permission denied/)
  await assert.rejects(as(U.coach, "select public.save_form($1,'custom','x',$2::jsonb)", [WS, JSON.stringify(QS)]), /form_questions_invalid/)
})

test('free text: trimmed, needed when required, blank when optional, up to 1,000 characters', async () => {
  const [r] = await requests(U.c1)
  await assert.rejects(answer(U.c1, r.id, { story: '   ', pain: 'no' }), /answers_incomplete/)
  await assert.rejects(answer(U.c1, r.id, { story: 'x'.repeat(1001), pain: 'no' }), /answer_too_long/)
  await assert.rejects(answer(U.c1, r.id, { story: 3, pain: 'no' }), /answers_invalid/)
  await assert.rejects(answer(U.c1, r.id, { story: 'ok', pain: 'no', made_up: 'x' }), /answers_invalid/)
  await assert.rejects(answer(U.c2, r.id, { story: 'not mine', pain: 'no' }), /form_closed/)
  await answer(U.c1, r.id, { story: "  It's been <b>good</b>\nSecond line ", extra: ' ', pain: 'no' })
  await assert.rejects(answer(U.c1, r.id, { story: 'again', pain: 'no' }), /form_already_sent/)
  const got = await as(U.coach, 'select question_key, option_key, text_value from public.form_answers order by question_key')
  assert.deepEqual(got, [{ question_key: 'pain', option_key: 'no', text_value: null }, { question_key: 'story', option_key: null, text_value: "It's been <b>good</b>\nSecond line" }])
  assert.equal((await as(U.c2, 'select 1 from public.form_answers')).length, 0)
  assert.equal((await as(U.coach, "select 1 from public.notifications where kind = 'form_answered'")).length, 1)
  assert.deepEqual((await claim()).filter((x) => x.kind === 'form_sent'), [], 'no email once it is answered')
})

test('a client answers the version they were sent, even after a new one is published', async () => {
  await send(U.coach, F, [C.c2])
  await save(U.coach, F, 'Food diary v2', [{ key: 'other', prompt: 'New question', kind: 'text' }])
  assert.equal(await publish(U.coach, F), 2)
  const [r] = await requests(U.c2)
  const mail = (await claim()).find((x) => x.kind === 'form_sent')
  assert.deepEqual([mail.email, mail.business, mail.subject], ['cf-c2@example.com', 'Peak Form', r.id])
  await answer(U.c2, r.id, { story: 'old questions', pain: 'yes' })
  await assert.rejects(as(U.coach, 'select public.withdraw_form($1)', [r.id]), /form_closed/)
})

test('two forms are separate; discarding and removing behave', async () => {
  const g = await save(U.coach, null, 'Second form')
  await save(U.coach, F, 'Edited name')
  assert.equal(await one(U.coach, 'select public.discard_custom_draft($1,$2)', [WS, F]), true)
  assert.equal(await one(U.coach, 'select name from public.forms where id = $1', [F]), 'Food diary v2')
  assert.equal(await one(U.coach, 'select public.discard_custom_draft($1,$2)', [WS, g]), false, 'a form never published goes with its draft')
  await send(U.coach, F, [C.c1])
  await as(U.coach, 'select public.archive_custom_form($1,$2)', [WS, F])
  assert.equal((await requests(U.c1)).filter((x) => !x.answered_at).length, 0, 'open requests are withdrawn')
  assert.equal((await requests(U.c1)).filter((x) => x.answered_at).length, 1, 'answers stay')
  await assert.rejects(send(U.coach, F, [C.c1]), /form_not_published/)
  assert.equal((await as(U.coach, 'select public.active_checkin_form($1) f', [WS]))[0].f, (await su("select id from public.questionnaires where workspace_id is null and purpose='checkin'")).rows[0].id, 'the check-in form is untouched')
})

test('free text in the weekly check-in and the intake, kept from AI', async () => {
  for (const p of ['checkin', 'intake']) { await as(U.coach, 'select public.save_form($1,$2,$3,$4::jsonb)', [WS, p, p, JSON.stringify(QS)]); await as(U.coach, 'select public.publish_form($1,$2)', [WS, p]) }
  const week = (await su("select (date_trunc('week', app.local_today($1)::timestamp)::date - 7)::text w", [WS])).rows[0].w
  await as(U.c1, 'select public.submit_weekly_checkin($1,$2,$3)', [WS, week, JSON.stringify({ story: 'Private words here', pain: 'no' })])
  assert.equal(await one(U.c1, "select text_value from public.checkin_answers where question_key = 'story'"), 'Private words here')
  const b = (await su('select app.ai_client_bundle($1, $2::date, $2::date + 6) b', [C.c1, week])).rows[0].b
  assert.ok(!JSON.stringify(b).includes('Private words'))
  const x = await one(U.c1, 'select public.export_my_data($1)', [WS])
  assert.equal(x.checkins[0].answers.find((a) => a.question === 'Tell me about your week').answer, 'Private words here')
  assert.equal(x.forms.length, 1)
  assert.match(JSON.stringify(x.forms), /Second line/)
})

const begin = (u, name = 'Welcome pack.pdf', size = 2000, mime = 'application/pdf') => one(u, 'select public.begin_intake_file($1,$2,$3,$4)', [WS, name, mime, size])
const put = (u, path, size = 2000, mime = 'application/pdf') => as(u, "insert into storage.objects (bucket_id, name, owner, metadata) values ('intake-files',$1,$2,$3)", [path, u, { size, mimetype: mime }])
test('intake attachments: limits, who can touch them, and the email to the client', async () => {
  await assert.rejects(begin(U.c1), /forbidden/)
  await assert.rejects(begin(U.other), /forbidden/)
  await assert.rejects(begin(U.coach, 'run.exe', 2000, 'application/x-msdownload'), /file_invalid/)
  await assert.rejects(begin(U.coach, '../x.pdf'), /file_invalid/)
  await assert.rejects(begin(U.coach, 'big.pdf', 10485761), /file_invalid/)
  const a = await begin(U.coach), b = await begin(U.coach, 'Second.pdf', 9_000_000)
  await assert.rejects(begin(U.coach, 'Third.pdf', 9_000_000), /file_limit/)
  await assert.rejects(put(U.other, a.path), /row-level security/)
  await assert.rejects(put(U.coach, `${WS}/elsewhere`), /row-level security/)
  await assert.rejects(as(U.coach, 'select public.finish_intake_file($1)', [a.id]), /file_missing/)
  await put(U.coach, a.path); await as(U.coach, 'select public.finish_intake_file($1)', [a.id])
  await put(U.coach, b.path, 9_500_000)
  await assert.rejects(as(U.coach, 'select public.finish_intake_file($1)', [b.id]), /file_invalid/, 'a bigger file than was asked for')
  const sees = (u) => as(u, "select name from storage.objects where bucket_id = 'intake-files'")
  assert.equal((await sees(U.c1)).length, 0, 'not before they finish')

  await as(U.c1, 'select public.submit_intake($1,$2)', [WS, JSON.stringify({ story: 'Hello', pain: 'no' })])
  assert.deepEqual((await sees(U.c1)).map((x) => x.name), [a.path])
  assert.equal((await sees(U.c2)).length, 0); assert.equal((await sees(U.x1)).length, 0)
  assert.equal(await one(U.c1, 'select public.save_intake_links($1,$2)', [WS, JSON.stringify({ [a.id]: 'token-abc-123456', [b.id]: 'token-abc-123456' })]), 1)
  await assert.rejects(as(U.c2, 'select public.save_intake_links($1,$2)', [WS, '{}']), /forbidden/)
  await assert.rejects(as(U.coach, 'select * from public.intake_file_links'), /permission denied/)
  // Turning updates off doesn't lose the documents.
  await as(U.c1, 'select public.set_email_updates(false)')
  const mail = (await claim()).find((x) => x.kind === 'intake_files')
  assert.deepEqual([mail.email, mail.business], ['cf-c1@example.com', 'Peak Form'])
  assert.deepEqual(mail.files, [{ name: 'Welcome pack.pdf', mime: 'application/pdf', size: 2000, path: a.path, token: 'token-abc-123456' }])

  await assert.rejects(as(U.coach, 'select public.remove_intake_file($1)', [a.id]), /file_still_there/)
  await assert.rejects(as(U.c1, 'select public.remove_intake_file($1)', [a.id]), /forbidden/)
  assert.equal((await as(U.c1, "delete from storage.objects where name = $1 returning 1", [a.path])).length, 0)
  for (const f of [a, b]) { await as(U.coach, 'delete from storage.objects where name = $1', [f.path]); await as(U.coach, 'select public.remove_intake_file($1)', [f.id]) }
  await as(U.c2, 'select public.submit_intake($1,$2)', [WS, JSON.stringify({ story: 'Hello', pain: 'no' })])
  assert.deepEqual(await box('c2', 'intake_files'), [], 'no attachments, no email')
})

test('the nutrition switch: owner only, on to start with', async () => {
  assert.equal(await one(U.c1, 'select nutrition_on from public.workspaces where id = $1', [WS]), true)
  for (const k of ['c1', 'other']) await assert.rejects(as(U[k], 'select public.set_nutrition($1,false)', [WS]), /forbidden/)
  await as(U.coach, 'select public.set_nutrition($1,false)', [WS])
  assert.equal(await one(U.c1, 'select nutrition_on from public.workspaces where id = $1', [WS]), false)
  await as(U.coach, 'select public.set_nutrition($1,true)', [WS])
})

const row = (o = {}) => ({ date: today, meal: 'Breakfast', kcal: 400.5, protein_g: 30, carbs_g: 40, fat_g: 10, ...o })
const imp = (u, client, items) => one(u, 'select public.import_nutrition($1,$2,$3)', [WS, client, JSON.stringify(items)])
test('MyFitnessPal: a client imports their own, a coach any of theirs; a day is replaced, not doubled', async () => {
  assert.equal(await imp(U.c1, null, [row(), row({ meal: 'Lunch', fat_g: null })]), 1)
  assert.equal(await imp(U.c1, C.c2, [row({ kcal: 999 })]), 1, "a client id from a client is ignored: it's their own diary")
  assert.equal((await su('select count(*)::int n from public.nutrition_imports where client_id = $1', [C.c2])).rows[0].n, 0)
  assert.equal(await imp(U.coach, C.c1, [row({ kcal: 500 })]), 1)
  assert.deepEqual((await as(U.c1, 'select meal, kcal::float kcal, by_coach from public.nutrition_imports')), [{ meal: 'Breakfast', kcal: 500, by_coach: true }])
  assert.equal((await as(U.c2, 'select 1 from public.nutrition_imports')).length, 0)
  await assert.rejects(imp(U.other, C.c1, [row()]), /forbidden/)
  await assert.rejects(imp(U.coach, C.x1, [row()]), /forbidden/)
  for (const bad of [[], [row({ date: 'soon' })], [row({ date: '2019-01-01' })], [row({ kcal: -1 })], [row({ meal: '' })], [row(), row()], [row({ kcal: 'lots' })]])
    await assert.rejects(imp(U.c1, null, bad), /import_file_invalid/, JSON.stringify(bad))
  assert.equal((await as(U.c1, 'select 1 from public.nutrition_imports')).length, 1, 'a bad file changes nothing')
  assert.equal((await one(U.c1, 'select public.export_my_data($1)', [WS])).myfitnesspal.length, 1)
  await assert.rejects(as(U.other, 'select public.clear_nutrition_import($1,$2)', [WS, C.c1]), /forbidden/)
  await as(U.c1, 'select public.clear_nutrition_import($1,null)', [WS])
  assert.equal((await as(U.c1, 'select 1 from public.nutrition_imports')).length, 0)
})

test('erasing a client removes their forms, answers and imports', async () => {
  await imp(U.coach, C.c1, [row()])
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.c1])
  await as(U.coach, 'select public.erase_client($1, $2)', [C.c1, 'Test c1'])
  for (const t of ['form_requests', 'nutrition_imports', 'intake_submissions']) assert.equal((await su(`select count(*)::int n from public.${t} where client_id = $1`, [C.c1])).rows[0].n, 0, t)
  assert.equal((await su("select count(*)::int n from public.form_answers where text_value like 'It%'")).rows[0].n, 0)
})
