// Privacy controls tests (P07) against a real, disposable Postgres. Invented people and values only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({
  host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329),
  user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 6,
})
const su = (sql, params) => pool.query(sql, params)
async function asRole(role, claims, sql, params = []) {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query(`set local role ${role}`)
    if (claims) await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const as = (user, sql, params, aal = 'aal2') => asRole('authenticated', { sub: user, aal }, sql, params)
const anon = (sql, params) => asRole('anon', null, sql, params)
const TOKEN = 'job-token-for-privacy-tests-0123456789abcdef'
const U = {}, C = {}, M = {}
let WS, WX, WEEK

const count = async (table, col, v) => (await su(`select count(*)::int n from public.${table} where ${col} = $1`, [v])).rows[0].n

before(async () => {
  await su("insert into public.job_tokens (name, digest) values ('email_job', sha256(convert_to($1, 'UTF8'))) on conflict (name) do update set digest = excluded.digest", [TOKEN])
  for (const k of ['coach', 'otherCoach', 'p1', 'p2', 'p3']) {
    U[k] = crypto.randomUUID()
    await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `pv-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Privacy Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Privacy Other') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (ws, u, role) => (await su('insert into public.memberships (workspace_id, user_id, role) values ($1,$2,$3) returning id', [ws, u, role])).rows[0].id
  M.coach = await member(WS, U.coach, 'owner')
  await member(WX, U.otherCoach, 'owner')
  for (const [k, name] of [['p1', 'Alex Example'], ['p2', 'Blair Example'], ['p3', 'Casey Example']]) {
    M[k] = await member(WS, U[k], 'client')
    C[k] = (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [WS, M[k], name])).rows[0].id
    await su("insert into public.consent_events (workspace_id, client_id, purpose, notice_version, granted) values ($1,$2,'privacy_notice','pilot-2026-12',true)", [WS, C[k]])
  }
  // Some history for p1: a measurement, a check-in with feedback, a target, a notification, an invitation, an email row.
  WEEK = (await su("select (date_trunc('week', now())::date - 14)::text w")).rows[0].w
  await su("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps',current_date - 3, 6400)", [WS, C.p1])
  const q = (await su("select id from public.questionnaires where workspace_id is null and purpose = 'checkin' order by version desc limit 1")).rows[0].id
  const opts = (await su('select distinct on (question_key) question_key, key from public.questionnaire_options where questionnaire_id = $1 order by question_key, position', [q])).rows
  const ck = (await su('insert into public.weekly_checkins (workspace_id, client_id, questionnaire_id, week_start) values ($1,$2,$3,$4) returning id', [WS, C.p1, q, WEEK])).rows[0].id
  for (const o of opts) await su('insert into public.checkin_answers (workspace_id, checkin_id, questionnaire_id, question_key, option_key) values ($1,$2,$3,$4,$5)', [WS, ck, q, o.question_key, o.key])
  const tpl = (await su('select id, body from public.feedback_templates limit 1')).rows[0]
  await su('insert into public.checkin_reviews (checkin_id, workspace_id, reviewer_id) values ($1,$2,$3)', [ck, WS, M.coach])
  await su('insert into public.checkin_review_items (workspace_id, checkin_id, position, template_id, body_snapshot) values ($1,$2,1,$3,$4)', [WS, ck, tpl.id, tpl.body])
  await su("insert into public.client_targets (workspace_id, client_id, metric_key, target, starts_on, set_by) values ($1,$2,'steps',8000,current_date - 10,$3)", [WS, C.p1, M.coach])
  await su("insert into public.notifications (workspace_id, recipient_id, kind, event_key) values ($1,$2,'feedback_sent','test:pv-p1')", [WS, M.p1])
  await su("insert into public.invitations (workspace_id, email, token_digest, invited_by, expires_at, consumed_at, consumed_by) values ($1,'pv-p1@example.com',sha256('pv-p1'::bytea),$2,now() + interval '1 day',now(),$3)", [WS, M.coach, U.p1])
  await su("insert into public.email_outbox (user_id, workspace_id, kind, occurrence, status) values ($1,$2,'checkin_reminder',$3,'accepted')", [U.p1, WS, WEEK])
})
after(() => pool.end())

test('a client exports their own data, and nobody else can', async () => {
  const x = (await as(U.p1, 'select public.export_my_data($1) x', [WS]))[0].x
  assert.equal(x.format, 'coachmetric-export-1')
  assert.equal(x.profile.display_name, 'Alex Example')
  assert.equal(x.measurements.length, 1)
  assert.equal(x.checkins.length, 1)
  assert.equal(x.checkins[0].feedback.length, 1)
  assert.ok(Object.keys(x.checkins[0].answers).length > 0)
  assert.equal(x.targets.length, 1)
  assert.equal(x.choices[0].purpose, 'privacy_notice')
  // Another client's export holds none of p1's history.
  const y = (await as(U.p2, 'select public.export_my_data($1) x', [WS]))[0].x
  assert.equal(y.profile.display_name, 'Blair Example')
  assert.deepEqual([y.measurements.length, y.checkins.length], [0, 0])
  // Wrong workspace, coach of another workspace, owner without MFA, anonymous.
  await assert.rejects(as(U.p1, 'select public.export_my_data($1)', [WX]), /forbidden/)
  await assert.rejects(as(U.otherCoach, 'select public.export_client_data($1)', [C.p1]), /forbidden/)
  await assert.rejects(as(U.coach, 'select public.export_client_data($1)', [C.p1], 'aal1'), /forbidden/)
  await assert.rejects(as(U.p2, 'select public.export_client_data($1)', [C.p1]), /forbidden/)
  await assert.rejects(anon('select public.export_my_data($1)', [WS]), /permission denied/)
  const o = (await as(U.coach, 'select public.export_client_data($1) x', [C.p1]))[0].x
  assert.deepEqual(o.checkins, x.checkins)
})

test('requests: the client asks, the owner works the queue, nobody else sees it', async () => {
  const r1 = (await as(U.p2, "select public.submit_rights_request($1, 'access') id", [WS]))[0].id
  const again = (await as(U.p2, "select public.submit_rights_request($1, 'access') id", [WS]))[0].id
  assert.equal(again, r1, 'asking twice returns the open request')
  await assert.rejects(as(U.p2, "select public.submit_rights_request($1, 'delete_everything')", [WS]), /request_kind_invalid/)
  await assert.rejects(as(U.coach, "select public.submit_rights_request($1, 'access')", [WS]), /forbidden/)
  assert.equal((await as(U.coach, 'select id from public.rights_requests where id = $1', [r1])).length, 1)
  assert.equal((await as(U.p3, 'select id from public.rights_requests where id = $1', [r1])).length, 0)
  assert.equal((await as(U.otherCoach, 'select id from public.rights_requests where id = $1', [r1])).length, 0)
  await assert.rejects(as(U.p2, "update public.rights_requests set status = 'completed' where id = $1", [r1]), /permission denied/)
  // Completing an access request needs an export made after it arrived.
  await assert.rejects(as(U.coach, "select public.update_rights_request($1, 'completed', 'exported')", [r1]), /export_needed/)
  await as(U.coach, "select public.update_rights_request($1, 'in_progress')", [r1])
  await as(U.coach, 'select public.export_client_data($1)', [C.p2])
  await as(U.coach, "select public.update_rights_request($1, 'completed', 'exported')", [r1])
  const done = (await su('select status, outcome, closed_at from public.rights_requests where id = $1', [r1])).rows[0]
  assert.deepEqual([done.status, done.outcome, !!done.closed_at], ['completed', 'exported', true])
  await assert.rejects(as(U.coach, "select public.update_rights_request($1, 'refused')", [r1]), /request_closed/)
  await assert.rejects(as(U.otherCoach, "select public.update_rights_request($1, 'refused')", [r1]), /forbidden/)
  // Withdrawal is the requester's own action.
  const r2 = (await as(U.p2, "select public.submit_rights_request($1, 'objection') id", [WS]))[0].id
  await assert.rejects(as(U.p3, 'select public.withdraw_rights_request($1)', [r2]), /forbidden/)
  await as(U.p2, 'select public.withdraw_rights_request($1)', [r2])
  assert.equal((await su('select status from public.rights_requests where id = $1', [r2])).rows[0].status, 'withdrawn')
})

test('an erasure request is only completed by the erasure itself', async () => {
  const r = (await as(U.p1, "select public.submit_rights_request($1, 'erasure') id", [WS]))[0].id
  await assert.rejects(as(U.coach, "select public.update_rights_request($1, 'completed', 'not_applicable')", [r]), /erase_needed/)
  await assert.rejects(as(U.coach, "select public.erase_client($1, 'Alex Example')", [C.p1]), /archive_first/)
  await as(U.coach, 'select public.set_client_archived($1, true)', [C.p1])
  await assert.rejects(as(U.coach, "select public.erase_client($1, 'alex example')", [C.p1]), /confirm_mismatch/)
  await assert.rejects(as(U.otherCoach, "select public.erase_client($1, 'Alex Example')", [C.p1]), /forbidden/)
  await assert.rejects(as(U.p1, "select public.erase_client($1, 'Alex Example')", [C.p1]), /forbidden/)
  await as(U.coach, "select public.erase_client($1, 'Alex Example')", [C.p1])

  for (const [t, col, v] of [['client_profiles', 'id', C.p1], ['metric_observations', 'client_id', C.p1], ['weekly_checkins', 'client_id', C.p1],
    ['client_targets', 'client_id', C.p1], ['consent_events', 'client_id', C.p1], ['notifications', 'recipient_id', M.p1],
    ['invitations', 'consumed_by', U.p1], ['email_outbox', 'user_id', U.p1]])
    assert.equal(await count(t, col, v), 0, `${t} cleared`)
  const req = (await su('select status, outcome, client_id, requested_by from public.rights_requests where id = $1', [r])).rows[0]
  assert.deepEqual([req.status, req.outcome, req.client_id, req.requested_by], ['completed', 'erased', null, null])
  assert.equal((await su('select status from public.memberships where id = $1', [M.p1])).rows[0].status, 'removed')
  assert.equal((await su('select reason from public.deletion_ledger where client_id = $1', [C.p1])).rows[0].reason, 'rights_request')
  // The erased person can no longer reach the workspace.
  await assert.rejects(as(U.p1, 'select public.export_my_data($1)', [WS]), /forbidden/)
  // Other clients are untouched.
  assert.equal(await count('client_profiles', 'id', C.p2), 1)
  assert.equal(await count('consent_events', 'client_id', C.p2), 1)
  // Nobody reads the ledger through the API.
  await assert.rejects(as(U.coach, 'select * from public.deletion_ledger'), /permission denied/)
})

test('a restored backup is reconciled: erased clients are erased again', async () => {
  // Simulate a restore that brought the erased profile back.
  await su("insert into public.client_profiles (id, workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,'Alex Example',now())", [C.p1, WS, M.p1])
  await su("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps',current_date - 3, 6400)", [WS, C.p1])
  await assert.rejects(anon('select public.job_reapply_erasures($1)', ['wrong-token-wrong-token-wrong-token-xx']), /forbidden/)
  assert.equal((await anon('select public.job_reapply_erasures($1) n', [TOKEN]))[0].n, 1)
  assert.equal(await count('client_profiles', 'id', C.p1), 0)
  assert.equal(await count('metric_observations', 'client_id', C.p1), 0)
  assert.equal((await anon('select public.job_reapply_erasures($1) n', [TOKEN]))[0].n, 0, 'running it again changes nothing')
})

test('retention: dry run by default, paused until switched on, then applied once', async () => {
  // p3 was archived long ago; an old finished email row and an old used invitation for p3.
  await su("update public.client_profiles set archived_at = now() - interval '400 days' where id = $1", [C.p3])
  await su("insert into public.email_outbox (user_id, workspace_id, kind, occurrence, status, updated_at) values ($1,$2,'checkin_reminder',$3::date - 7,'accepted', now() - interval '100 days')", [U.p3, WS, WEEK])
  await su("insert into public.invitations (workspace_id, email, token_digest, invited_by, expires_at, revoked_at, created_at) values ($1,'pv-old@example.com',sha256('pv-old'::bytea),$2,now() - interval '199 days',now() - interval '199 days',now() - interval '200 days')", [WS, M.coach])
  await assert.rejects(anon('select public.job_retention($1)', ['wrong-token-wrong-token-wrong-token-xx']), /forbidden/)
  const dry = (await anon('select public.job_retention($1) r', [TOKEN]))[0].r
  assert.equal(dry.mode, 'dry_run')
  assert.ok(dry.archived_clients >= 1 && dry.finished_emails >= 1 && dry.closed_invitations >= 1)
  assert.equal(await count('client_profiles', 'id', C.p3), 1, 'a dry run deletes nothing')
  const paused = (await anon('select public.job_retention($1, true) r', [TOKEN]))[0].r
  assert.equal(paused.mode, 'paused')
  assert.equal(await count('client_profiles', 'id', C.p3), 1)
  await su('update public.app_controls set retention_delete = true')
  try {
    const applied = (await anon('select public.job_retention($1, true) r', [TOKEN]))[0].r
    assert.equal(applied.mode, 'applied')
    assert.equal(await count('client_profiles', 'id', C.p3), 0)
    assert.equal((await su('select reason from public.deletion_ledger where client_id = $1', [C.p3])).rows[0].reason, 'retention')
    assert.equal(await count('client_profiles', 'id', C.p2), 1, 'clients inside the period stay')
    const again = (await anon('select public.job_retention($1, true) r', [TOKEN]))[0].r
    assert.equal(again.archived_clients, 0)
  } finally { await su('update public.app_controls set retention_delete = false') }
})
