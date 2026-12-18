// CM08 review workspace tests against a real, disposable Postgres.
// Run: npm run db:test. Every name, email and value here is invented.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({
  host: process.env.PGHOST || '/tmp/pg',
  port: +(process.env.PGPORT || 54329),
  user: process.env.PGUSER || 'postgres',
  database: process.env.PGDATABASE || 'cm_test',
  max: 8,
})
const su = (sql, params) => pool.query(sql, params)
const id = () => crypto.randomUUID()

async function as(user, sql, params = [], aal = 'aal2') {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal })])
    const r = await c.query(sql, params)
    await c.query('commit')
    return r.rows
  } catch (e) {
    await c.query('rollback')
    throw e
  } finally {
    c.release()
  }
}
function addDays(iso, n) {
  const [y, m, dd] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, dd) + n * 86400000).toISOString().slice(0, 10)
}

const U = {}, C = {}, K = {}
let WS, WX, today, T, A
const save = (user, checkin, rev, templates, actions = [], steps = null) =>
  as(user, 'select public.save_review_draft($1, $2, $3::uuid[], $4::jsonb, $5) r', [checkin, rev, templates, JSON.stringify(actions), steps]).then((r) => r[0].r)
const send = (user, checkin, key, rev) =>
  as(user, 'select public.send_review($1, $2, $3) r', [checkin, key, rev]).then((r) => r[0].r)

before(async () => {
  for (const k of ['coach', 'otherCoach', 'c1', 'c2', 'c3']) {
    U[k] = id()
    await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `rv-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Review Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Elsewhere Coaching') returning id")).rows[0].id
  for (const w of [WS, WX])
    await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) =>
    (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  await member(WS, U.coach, 'owner')
  await member(WX, U.otherCoach, 'owner')
  for (const [k, name] of [['c1', 'Rowan Test'], ['c2', 'Sky Test'], ['c3', 'Tate Test']]) {
    const mid = await member(WS, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, mid, name])).rows[0].id
  }
  today = (await su('select app.local_today($1)::text t', [WS])).rows[0].t
  const [y, m, dd] = today.split('-').map(Number)
  const lastWeek = addDays(today, -((new Date(Date.UTC(y, m - 1, dd)).getUTCDay() + 6) % 7) - 7)
  const q = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  const opts = (await su('select distinct on (question_key) question_key, key from public.questionnaire_options where questionnaire_id = $1 order by question_key, position', [q])).rows
  const answers = Object.fromEntries(opts.map((o) => [o.question_key, o.key]))
  for (const k of ['c1', 'c2', 'c3']) K[k] = (await as(U[k], 'select public.submit_weekly_checkin($1, $2, $3) id', [WS, lastWeek, answers]))[0].id
  T = (await su("select id from public.feedback_templates where active order by grp, body limit 4")).rows.map((r) => r.id)
  A = (await su('select id from public.action_templates where active order by position limit 6')).rows.map((r) => r.id)
})
after(() => pool.end())

test('a draft saves, resumes with its revision and refuses a stale save', async () => {
  const actions = [{ template_id: A[0], due_on: addDays(today, 3) }]
  assert.equal(await save(U.coach, K.c1, null, [T[0]], actions, 8000), 1)
  // Resuming: the coach reads the draft back exactly as saved.
  const [d] = await as(U.coach, 'select revision, template_ids, actions, steps_target from public.review_drafts where checkin_id = $1', [K.c1])
  assert.deepEqual([d.revision, d.template_ids, d.actions, d.steps_target], [1, [T[0]], actions, 8000])
  assert.equal(await save(U.coach, K.c1, 1, [T[0], T[1]], actions, 8000), 2)
  // A second tab still holding revision 1 cannot overwrite revision 2.
  await assert.rejects(save(U.coach, K.c1, 1, [T[2]]), /draft_conflict/)
  // Nor can a tab that thought there was no draft yet.
  await assert.rejects(save(U.coach, K.c1, null, [T[2]]), /draft_conflict/)
  const [after] = await as(U.coach, 'select revision, template_ids from public.review_drafts where checkin_id = $1', [K.c1])
  assert.deepEqual([after.revision, after.template_ids], [2, [T[0], T[1]]])
})

test('drafts reject bad messages, actions and targets', async () => {
  await assert.rejects(save(U.coach, K.c2, null, T), /templates_invalid/) // four messages
  await assert.rejects(save(U.coach, K.c2, null, [T[0], T[0]]), /templates_invalid/)
  await assert.rejects(save(U.coach, K.c2, null, [id()]), /templates_invalid/)
  await assert.rejects(save(U.coach, K.c2, null, [T[0]], [{ template_id: A[0], due_on: addDays(today, -1) }]), /actions_invalid/)
  await assert.rejects(save(U.coach, K.c2, null, [T[0]], [{ template_id: A[0], due_on: addDays(today, 29) }]), /actions_invalid/)
  await assert.rejects(save(U.coach, K.c2, null, [T[0]], [{ template_id: id(), due_on: today }]), /actions_invalid/)
  await assert.rejects(save(U.coach, K.c2, null, [T[0]], [{ template_id: A[0], due_on: today }, { template_id: A[0], due_on: today }]), /actions_invalid/)
  await assert.rejects(save(U.coach, K.c2, null, [T[0]], A.map((a) => ({ template_id: a, due_on: today }))), /actions_invalid/) // six
  await assert.rejects(save(U.coach, K.c2, null, [T[0]], [{ template_id: A[0], due_on: 'soon' }]), /actions_invalid/)
  await assert.rejects(save(U.coach, K.c2, null, [T[0]], [], 500), /value_out_of_range/)
  // An empty draft is fine to save (the coach may stop half way), but can't be sent.
  assert.equal(await save(U.coach, K.c2, null, []), 1)
  await assert.rejects(send(U.coach, K.c2, id(), 1), /templates_invalid/)
})

test('send goes once: retries with the same key change nothing', async () => {
  const key = id()
  await assert.rejects(send(U.coach, K.c1, key, 1), /draft_conflict/) // stale revision
  assert.equal(await send(U.coach, K.c1, key, 2), 'sent')
  assert.equal(await send(U.coach, K.c1, key, 2), 'already_sent')
  await assert.rejects(send(U.coach, K.c1, id(), 2), /already_reviewed/)
  await assert.rejects(save(U.coach, K.c1, null, [T[0]]), /already_reviewed/)
  const items = (await su('select body_snapshot from public.checkin_review_items where checkin_id = $1 order by position', [K.c1])).rows
  assert.equal(items.length, 2)
  const acts = (await su('select due_on::text, completed_at from public.client_actions where checkin_id = $1', [K.c1])).rows
  assert.deepEqual(acts, [{ due_on: addDays(today, 3), completed_at: null }])
  const tgt = (await su("select target::int from public.client_targets where client_id = $1 and metric_key = 'steps' and ends_on is null", [C.c1])).rows
  assert.deepEqual(tgt, [{ target: 8000 }])
  assert.equal((await su('select count(*)::int n from public.review_drafts where checkin_id = $1', [K.c1])).rows[0].n, 0)
  assert.equal((await su("select count(*)::int n from public.notifications n join public.client_profiles cp on cp.membership_id = n.recipient_id where cp.id = $1 and n.kind = 'feedback_sent'", [C.c1])).rows[0].n, 1)
})

test('two clicks at the same moment send once', async () => {
  const rev = await save(U.coach, K.c3, null, [T[3]], [{ template_id: A[1], due_on: today }])
  const key = id()
  const results = await Promise.all([send(U.coach, K.c3, key, rev), send(U.coach, K.c3, key, rev)])
  assert.deepEqual(results.sort(), ['already_sent', 'sent'])
  assert.equal((await su('select count(*)::int n from public.client_actions where checkin_id = $1', [K.c3])).rows[0].n, 1)
  assert.equal((await su('select count(*)::int n from public.checkin_review_items where checkin_id = $1', [K.c3])).rows[0].n, 1)
})

test('clients see and tick only their own actions; drafts stay with the coach', async () => {
  const mine = await as(U.c1, 'select id, body_snapshot from public.client_actions')
  assert.equal(mine.length, 1)
  await as(U.c1, 'select public.set_action_done($1, true)', [mine[0].id])
  assert.ok((await su('select completed_at from public.client_actions where id = $1', [mine[0].id])).rows[0].completed_at)
  await as(U.c1, 'select public.set_action_done($1, false)', [mine[0].id])
  assert.equal((await su('select completed_at from public.client_actions where id = $1', [mine[0].id])).rows[0].completed_at, null)
  await assert.rejects(as(U.c2, 'select public.set_action_done($1, true)', [mine[0].id]), /forbidden/)
  await assert.rejects(as(U.coach, 'select public.set_action_done($1, true)', [mine[0].id]), /forbidden/)
  // Clients never read drafts, even their own check-in's.
  assert.equal((await as(U.c2, 'select * from public.review_drafts')).length, 0)
  // The client sees the feedback on their check-in.
  assert.equal((await as(U.c1, 'select * from public.checkin_review_items where checkin_id = $1', [K.c1])).length, 2)
})

test('another workspace sees and changes none of it', async () => {
  assert.equal((await as(U.otherCoach, 'select * from public.review_drafts')).length, 0)
  assert.equal((await as(U.otherCoach, 'select * from public.client_actions')).length, 0)
  assert.equal((await as(U.otherCoach, 'select * from public.checkin_review_items')).length, 0)
  await assert.rejects(save(U.otherCoach, K.c2, 1, [T[0]]), /forbidden/)
  await assert.rejects(send(U.otherCoach, K.c2, id(), 1), /forbidden/)
  // Without MFA the owner can't act either.
  await assert.rejects(as(U.coach, 'select public.save_review_draft($1, 1, $2::uuid[], $3::jsonb, null)', [K.c2, [T[0]], '[]'], 'aal1'), /forbidden/)
  // Direct writes are closed to everyone.
  await assert.rejects(as(U.coach, 'insert into public.client_actions (workspace_id, client_id, checkin_id, template_id, body_snapshot, due_on) values ($1,$2,$3,$4,$5,$6)', [WS, C.c2, K.c2, A[0], 'x', today]), /permission denied/)
  await assert.rejects(as(U.coach, 'update public.review_drafts set revision = 9'), /permission denied/)
})

test('export lists actions and erasure removes them with the drafts', async () => {
  const ex = (await as(U.c1, 'select public.export_my_data($1) e', [WS]))[0].e
  assert.equal(ex.actions.length, 1)
  assert.ok(ex.checkins.length >= 1)
  await save(U.coach, K.c2, 1, [T[0]])
  await su("select app.erase_client($1, 'owner_erasure')", [C.c2])
  await su("select app.erase_client($1, 'owner_erasure')", [C.c1])
  assert.equal((await su('select count(*)::int n from public.review_drafts where checkin_id = any($1)', [[K.c1, K.c2]])).rows[0].n, 0)
  assert.equal((await su('select count(*)::int n from public.client_actions where client_id = any($1)', [[C.c1, C.c2]])).rows[0].n, 0)
})
