// Policy and integrity tests against a real, disposable Postgres (P02–P03).
// Run: npm run db:test   (rebuilds the database from empty first)
// Every name, email and value here is invented. Emails use example.com.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({
  host: process.env.PGHOST || '/tmp/pg',
  port: +(process.env.PGPORT || 54329),
  user: process.env.PGUSER || 'postgres',
  database: process.env.PGDATABASE || 'cm_test',
  max: 4,
})

const U = {}
const id = () => crypto.randomUUID()
const su = (sql, params) => pool.query(sql, params)

// Runs one statement as a signed-in user (or anon when user is null) in its own transaction.
async function as(user, sql, params = [], aal = 'aal2') {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${user ? 'authenticated' : 'anon'}`)
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(user ? { sub: user, aal } : {}),
    ])
    const r = await c.query(sql, params)
    await c.query('commit')
    return r
  } catch (e) {
    await c.query('rollback')
    throw e
  } finally {
    c.release()
  }
}
const rows = async (user, sql, params, aal) => (await as(user, sql, params, aal)).rows
const denied = async (promise, pattern = /permission denied|row-level security|forbidden|invitation_invalid/) => {
  await assert.rejects(promise, (e) => {
    assert.match(e.message, pattern)
    return true
  })
}

const W = {}
const C = {}
let prog = {}

before(async () => {
  for (const k of ['ownerA', 'ownerB', 'assistantA', 'clientA1', 'clientA2', 'clientB1', 'suspendedA3', 'removedA4', 'admin', 'inviteeA5', 'unverifiedA6', 'outsider']) {
    U[k] = id()
    await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, $3)', [
      U[k], k.toLowerCase() + '@example.com', k === 'unverifiedA6' ? null : new Date(),
    ])
  }
  await su('insert into public.platform_admins (user_id) values ($1)', [U.admin])
  for (const k of ['A', 'B']) {
    W[k] = (await su("insert into public.workspaces (name) values ($1) returning id", ['Business ' + k])).rows[0].id
    await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'active')", [W[k]])
  }
  const member = async (ws, user, role, status = 'active') =>
    (await su('insert into public.memberships (workspace_id, user_id, role, status) values ($1,$2,$3,$4) returning id', [ws, user, role, status])).rows[0].id
  const client = async (ws, mid, name) =>
    (await su('insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,$3,now()) returning id', [ws, mid, name])).rows[0].id
  await member(W.A, U.ownerA, 'owner')
  await member(W.B, U.ownerB, 'owner')
  await member(W.A, U.assistantA, 'assistant')
  C.A1 = await client(W.A, await member(W.A, U.clientA1, 'client'), 'Alex Smith')
  C.A2 = await client(W.A, await member(W.A, U.clientA2, 'client'), 'Sam Lee')
  C.B1 = await client(W.B, await member(W.B, U.clientB1, 'client'), 'Alex Smith') // same display name, other business
  C.A3 = await client(W.A, await member(W.A, U.suspendedA3, 'client', 'suspended'), 'Jo Park')
  C.A4 = await client(W.A, await member(W.A, U.removedA4, 'client', 'removed'), 'Max Grey')
  for (const [k, ws] of [['A1', W.A], ['A2', W.A], ['B1', W.B]])
    await su("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps', app.local_today($1) - 1, 8000)", [ws, C[k]])

  // A published programme in A, assigned to A1 from a week ago.
  const p = (await su("insert into public.programmes (workspace_id, name) values ($1, 'Full body') returning id", [W.A])).rows[0].id
  const v = (await su('insert into public.programme_versions (workspace_id, programme_id, version) values ($1,$2,1) returning id', [W.A, p])).rows[0].id
  const s = (await su("insert into public.programme_sessions (workspace_id, version_id, position, name) values ($1,$2,1,'Day 1') returning id", [W.A, v])).rows[0].id
  const ex = (await su("select id from public.exercises where name in ('Bench press','Back squat') order by name")).rows.map((r) => r.id)
  for (const [i, e] of ex.entries())
    await su('insert into public.session_exercises (workspace_id, session_id, position, exercise_id, sets, rep_low, rep_high, start_kg) values ($1,$2,$3,$4,3,6,8,40)', [W.A, s, i + 1, e])
  await su('update public.programme_versions set published_at = now() where id = $1', [v])
  await su('insert into public.programme_assignments (workspace_id, client_id, version_id, starts_on) values ($1,$2,$3, app.local_today($1) - 7)', [W.A, C.A1, v])
  prog = { p, v, s, ex }
  const pb = (await su("insert into public.programmes (workspace_id, name) values ($1, 'B programme') returning id", [W.B])).rows[0].id
  prog.vB = (await su('insert into public.programme_versions (workspace_id, programme_id, version, published_at) values ($1,$2,1,now()) returning id', [W.B, pb])).rows[0].id
})

after(() => pool.end())

const lastMonday = async () =>
  (await su("select (app.local_today($1) - (extract(isodow from app.local_today($1))::int - 1) - 7)::text d", [W.A])).rows[0].d
const fullAnswers = async () => {
  const r = await su("select distinct on (question_key) question_key k, o.key o from public.questionnaire_options o join public.questionnaires f on f.id = o.questionnaire_id where f.workspace_id is null and f.purpose = 'checkin' order by question_key, o.position")
  return Object.fromEntries(r.rows.map((x) => [x.k, x.o]))
}

// ---------- anonymous ----------
test('anonymous users cannot read any tenant table', async () => {
  for (const t of ['workspaces', 'memberships', 'client_profiles', 'metric_observations', 'weekly_checkins', 'invitations', 'workout_logs', 'audit_log'])
    await denied(as(null, `select * from public.${t}`))
})

test('anonymous users cannot call write functions', async () => {
  await denied(as(null, 'select public.redeem_invitation($1,$2,true,$3)', ['x', 'Anon', 'v1']))
  await denied(as(null, 'select public.platform_overview()'))
})

// ---------- client isolation ----------
test('a client sees only their own observations, and counts reveal nothing else', async () => {
  const r = await rows(U.clientA1, 'select client_id from public.metric_observations')
  assert.ok(r.length >= 1)
  assert.ok(r.every((x) => x.client_id === C.A1))
  const [{ n }] = await rows(U.clientA1, 'select count(*)::int n from public.metric_observations')
  assert.equal(n, r.length)
})

test('a client sees only their own client profile', async () => {
  const r = await rows(U.clientA1, 'select id from public.client_profiles')
  assert.deepEqual(r.map((x) => x.id), [C.A1])
})

test('a client cannot write observations for another client in the same business', async () => {
  await denied(as(U.clientA1, "insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps', current_date - 2, 1)", [W.A, C.A2]))
})

test('a client cannot write into another business by changing the workspace id', async () => {
  // Direct writes are closed; the save function only ever writes the caller's own client record.
  await denied(as(U.clientA1, "insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps', current_date - 2, 1)", [W.B, C.B1]))
  await denied(as(U.clientA1, "select * from public.save_metric($1, 'steps', app.local_today($1) - 2, 1, null)", [W.B]))
  assert.equal((await su("select count(*)::int n from public.metric_observations where client_id = $1 and value = 1", [C.B1])).rows[0].n, 0)
})
test('a client cannot change their own role, workspace or archive state', async () => {
  await denied(as(U.clientA1, "update public.memberships set role = 'owner' where user_id = $1", [U.clientA1]))
  await denied(as(U.clientA1, 'update public.client_profiles set workspace_id = $1 where id = $2', [W.B, C.A1]))
  await denied(as(U.clientA1, 'update public.client_profiles set archived_at = now() where id = $1', [C.A1]))
  await denied(as(U.clientA1, 'select public.set_client_archived($1, true)', [C.A1]))
  const [{ archived_at }] = (await su('select archived_at from public.client_profiles where id = $1', [C.A1])).rows
  assert.equal(archived_at, null)
})

test('clients cannot read invitations or the audit log', async () => {
  assert.equal((await rows(U.clientA1, 'select id from public.invitations')).length, 0)
  await denied(as(U.clientA1, 'select * from public.audit_log'))
})

// ---------- owners ----------
test('an owner sees their own clients and none from another business', async () => {
  const r = await rows(U.ownerA, 'select id from public.client_profiles')
  const ids = r.map((x) => x.id)
  assert.ok(ids.includes(C.A1) && ids.includes(C.A2))
  assert.ok(!ids.includes(C.B1))
  const obs = await rows(U.ownerA, 'select distinct workspace_id from public.metric_observations')
  assert.deepEqual(obs.map((x) => x.workspace_id), [W.A])
})

test('an owner cannot see the other business by asking for its id', async () => {
  assert.equal((await rows(U.ownerA, 'select * from public.workspaces where id = $1', [W.B])).length, 0)
  assert.equal((await rows(U.ownerA, 'select * from public.client_profiles where id = $1', [C.B1])).length, 0)
  const r = await as(U.ownerA, 'update public.client_profiles set display_name = $1 where id = $2', ['Changed', C.B1])
  assert.equal(r.rowCount, 0)
})

test('an owner cannot write client measurements', async () => {
  await denied(as(U.ownerA, "insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps', current_date - 2, 1)", [W.A, C.A1]))
})

test('an owner cannot assign another business\'s programme', async () => {
  await assert.rejects(as(U.ownerA, 'select public.assign_programme($1,$2,current_date)', [C.A2, prog.vB]))
})

test('owners never see invitation token digests', async () => {
  await denied(as(U.ownerA, 'select token_digest from public.invitations'))
})

// ---------- assistants, suspended, removed ----------
test('assistant coaches have no access in the pilot', async () => {
  assert.equal((await rows(U.assistantA, 'select * from public.client_profiles')).length, 0)
  assert.equal((await rows(U.assistantA, 'select * from public.metric_observations')).length, 0)
  assert.equal((await rows(U.assistantA, 'select * from public.workspaces')).length, 0)
})

test('suspended and removed clients lose access on their next request', async () => {
  for (const u of [U.suspendedA3, U.removedA4]) {
    assert.equal((await rows(u, 'select * from public.client_profiles')).length, 0)
    await denied(as(u, "insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps', current_date - 2, 1)", [W.A, u === U.suspendedA3 ? C.A3 : C.A4]))
  }
})

test('suspending a business blocks its owner and clients', async () => {
  await su("update public.workspaces set status = 'suspended' where id = $1", [W.B])
  try {
    assert.equal((await rows(U.ownerB, 'select * from public.client_profiles')).length, 0)
    assert.equal((await rows(U.clientB1, 'select * from public.metric_observations')).length, 0)
  } finally {
    await su("update public.workspaces set status = 'active' where id = $1", [W.B])
  }
})

test('an archived client can read their history but not add to it', async () => {
  await su('update public.client_profiles set archived_at = now() where id = $1', [C.A2])
  try {
    assert.ok((await rows(U.clientA2, 'select * from public.metric_observations')).length >= 1)
    await denied(as(U.clientA2, "insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'steps', current_date - 3, 1)", [W.A, C.A2]))
  } finally {
    await su('update public.client_profiles set archived_at = null where id = $1', [C.A2])
  }
})

// ---------- integrity ----------
test('database rejects a child row pointing at another workspace, even for a privileged client', async () => {
  await assert.rejects(
    su("insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'hunger', current_date - 1, 1)", [W.A, C.B1]),
    /foreign key/,
  )
})

const save = (user, ws, metric, offset, value, expected = null) =>
  rows(user, 'select * from public.save_metric($1, $2, app.local_today($1) + $3::int, $4, $5)', [ws, metric, offset, value, expected])

test('a second entry for the same day updates it instead of duplicating it', async () => {
  const [a] = await save(U.clientA1, W.A, 'energy', 0, 3)
  assert.deepEqual(a, { outcome: 'saved', version: 1 })
  const [b] = await save(U.clientA1, W.A, 'energy', 0, 4, 1)
  assert.deepEqual(b, { outcome: 'saved', version: 2 })
  const r = (await su("select value, version from public.metric_observations where client_id = $1 and metric_key = 'energy'", [C.A1])).rows
  assert.equal(r.length, 1)
  assert.equal(+r[0].value, 4)
  // Direct inserts are closed to clients.
  await denied(as(U.clientA1, "insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value) values ($1,$2,'energy', app.local_today($1), 2)", [W.A, C.A1]))
})

test('out-of-range values, future dates and switched-off metrics are rejected', async () => {
  await assert.rejects(save(U.clientA1, W.A, 'energy', -1, 9), /value_out_of_range/)
  await assert.rejects(save(U.clientA1, W.A, 'steps', 2, 100), /date_out_of_window/)
  await assert.rejects(save(U.clientA1, W.A, 'steps', -31, 100), /date_out_of_window/)
  await su("insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) values ($1,$2,'weight', false) on conflict do nothing", [W.A, C.A1])
  await assert.rejects(save(U.clientA1, W.A, 'weight', -1, 70), /metric_disabled/)
})

test('a measured zero is stored as zero, and a missing day has no row', async () => {
  await save(U.clientA1, W.A, 'steps', -3, 0)
  const r = (await su("select local_date, value from public.metric_observations where client_id = $1 and metric_key = 'steps' and local_date >= app.local_today($2) - 4 order by local_date", [C.A1, W.A])).rows
  assert.equal(+r[0].value, 0)
  assert.equal((await su("select count(*)::int n from public.metric_observations where client_id = $1 and metric_key = 'steps' and local_date = app.local_today($2) - 4", [C.A1, W.A])).rows[0].n, 0)
})

// ---------- weekly check-ins and reviews ----------
test('weekly check-in: complete answers only, once per week, then owner review and client acknowledgement', async () => {
  const week = await lastMonday()
  const answers = await fullAnswers()
  const partial = { ...answers }
  delete partial.stress
  await assert.rejects(as(U.clientA1, 'select public.submit_weekly_checkin($1,$2,$3)', [W.A, week, partial]), /answers_incomplete/)
  await assert.rejects(as(U.clientA1, 'select public.submit_weekly_checkin($1,$2,$3)', [W.A, week, { ...answers, stress: 'extreme' }]), /answers_invalid/)
  const [{ submit_weekly_checkin: cid }] = await rows(U.clientA1, 'select public.submit_weekly_checkin($1,$2,$3)', [W.A, week, answers])
  await assert.rejects(as(U.clientA1, 'select public.submit_weekly_checkin($1,$2,$3)', [W.A, week, answers]), /already_submitted/)

  assert.equal((await rows(U.clientA2, 'select * from public.weekly_checkins where id = $1', [cid])).length, 0)
  assert.equal((await rows(U.ownerB, 'select * from public.weekly_checkins where id = $1', [cid])).length, 0)

  const t = (await su('select id from public.feedback_templates order by body limit 2')).rows.map((x) => x.id)
  await assert.rejects(as(U.clientA1, 'select public.submit_review($1,$2)', [cid, t]), /forbidden/)
  await assert.rejects(as(U.ownerB, 'select public.submit_review($1,$2)', [cid, t]), /forbidden/)
  await assert.rejects(as(U.ownerA, 'select public.submit_review($1,$2)', [cid, [t[0], t[0]]]), /templates_invalid/)
  await as(U.ownerA, 'select public.submit_review($1,$2)', [cid, t])
  await assert.rejects(as(U.ownerA, 'select public.submit_review($1,$2)', [cid, t]), /already_reviewed/)

  const items = await rows(U.clientA1, 'select body_snapshot from public.checkin_review_items where checkin_id = $1 order by position', [cid])
  assert.equal(items.length, 2)
  const ack = await as(U.clientA1, 'update public.checkin_reviews set acknowledged_at = now() where checkin_id = $1', [cid])
  assert.equal(ack.rowCount, 1)
  await denied(as(U.clientA1, 'update public.checkin_reviews set reviewer_id = reviewer_id where checkin_id = $1', [cid]))
  assert.equal((await rows(U.clientA1, "select * from public.notifications where kind = 'feedback_sent'")).length, 1)
  assert.equal((await su("select count(*)::int n from public.audit_log where entity = 'checkin_reviews'")).rows[0].n, 1)
})

// ---------- training ----------
test('workout logging is idempotent and limited to assigned sessions', async () => {
  const req = id()
  const sets = prog.ex.map((e) => ({ exercise_id: e, set_number: 1, kg: 40, reps: 8 }))
  const [{ log_workout: w1 }] = await rows(U.clientA1, 'select public.log_workout($1,$2,$3,app.local_today($1),$4)', [W.A, req, prog.s, JSON.stringify(sets)])
  const [{ log_workout: w2 }] = await rows(U.clientA1, 'select public.log_workout($1,$2,$3,app.local_today($1),$4)', [W.A, req, prog.s, JSON.stringify(sets)])
  assert.equal(w1, w2)
  assert.equal((await su('select count(*)::int n from public.set_logs where workout_id = $1', [w1])).rows[0].n, 2)
  await assert.rejects(as(U.clientA2, 'select public.log_workout($1,$2,$3,app.local_today($1),$4)', [W.A, id(), prog.s, JSON.stringify(sets)]), /session_not_assigned/)
  assert.equal((await rows(U.clientA2, 'select * from public.workout_logs')).length, 0)
  assert.equal((await rows(U.clientA2, 'select * from public.programme_sessions')).length, 0)
  assert.equal((await rows(U.clientA1, 'select * from public.programme_sessions')).length, 1)
})

test('a timed workout keeps its start time and warm-up sets; a retry changes nothing (CM12)', async () => {
  const req = id()
  const sets = [{ exercise_id: prog.ex[0], set_number: 1, kg: 20, reps: 10, warmup: true }, { exercise_id: prog.ex[0], set_number: 2, kg: 50, reps: 8 }]
  const call = (started) => rows(U.clientA1, "select public.log_workout_timed($1,$2,$3,app.local_today($1),$4, $5) id", [W.A, req, prog.s, JSON.stringify(sets), started]).then((r) => r[0].id)
  const w = await call(new Date(Date.now() - 48 * 60000).toISOString())
  assert.equal(await call(new Date(Date.now() - 5 * 60000).toISOString()), w)
  const [row] = (await su("select round(extract(epoch from completed_at - started_at) / 60)::int m from public.workout_logs where id = $1", [w])).rows
  assert.equal(row.m, 48)
  assert.deepEqual((await su('select set_number, warmup from public.set_logs where workout_id = $1 order by set_number', [w])).rows, [{ set_number: 1, warmup: true }, { set_number: 2, warmup: false }])
  // A start time more than 6 hours before saving is not kept.
  const w2 = (await rows(U.clientA1, "select public.log_workout_timed($1,$2,$3,app.local_today($1),$4, now() - interval '9 hours') id", [W.A, id(), prog.s, JSON.stringify(sets)]))[0].id
  assert.equal((await su('select started_at from public.workout_logs where id = $1', [w2])).rows[0].started_at, null)
  await assert.rejects(as(U.clientA2, "select public.log_workout_timed($1,$2,$3,app.local_today($1),$4, now())", [W.A, id(), prog.s, JSON.stringify(sets)]), /session_not_assigned/)
})

test('a published programme version is frozen, so history keeps its version', async () => {
  await assert.rejects(as(U.ownerA, "update public.programme_sessions set name = 'Changed' where id = $1", [prog.s]), /version_published/)
  await assert.rejects(as(U.ownerA, 'delete from public.session_exercises where session_id = $1', [prog.s]), /version_published/)
  const v2 = (await rows(U.ownerA, 'insert into public.programme_versions (workspace_id, programme_id, version) values ($1,$2,2) returning id', [W.A, prog.p]))[0].id
  await as(U.ownerA, "insert into public.programme_sessions (workspace_id, version_id, position, name) values ($1,$2,1,'Day 1 v2')", [W.A, v2])
  await assert.rejects(as(U.ownerA, 'select public.assign_programme($1,$2,current_date)', [C.A1, v2]), /version_not_published/)
  const logged = (await su('select distinct version_id from public.workout_logs where client_id = $1', [C.A1])).rows
  assert.deepEqual(logged.map((x) => x.version_id), [prog.v])
})

// ---------- invitations ----------
test('invitations: single use, bound to the verified address, expiring and revocable', async () => {
  const [{ invitation_id, token }] = await rows(U.ownerA, 'select * from public.create_invitation($1,$2)', [W.A, 'InviteeA5@Example.com'])
  assert.equal(token.length, 64)
  await denied(as(U.clientA1, 'select * from public.create_invitation($1,$2)', [W.A, 'x@example.com']))
  await denied(as(U.ownerB, 'select * from public.create_invitation($1,$2)', [W.A, 'x@example.com']))

  await denied(as(U.outsider, 'select public.redeem_invitation($1,$2,true,$3)', [token, 'Wrong person', 'v1']))
  await denied(as(U.inviteeA5, 'select public.redeem_invitation($1,$2,true,$3)', ['0'.repeat(64), 'Guess', 'v1']))
  await assert.rejects(as(U.inviteeA5, 'select public.redeem_invitation($1,$2,false,$3)', [token, 'Jordan', 'v1']), /adult_required/)

  const [{ redeem_invitation: cid }] = await rows(U.inviteeA5, 'select public.redeem_invitation($1,$2,true,$3)', [token, 'Jordan Lee', 'v1'])
  assert.ok(cid)
  await denied(as(U.inviteeA5, 'select public.redeem_invitation($1,$2,true,$3)', [token, 'Jordan Lee', 'v1']))
  assert.deepEqual((await rows(U.inviteeA5, 'select id from public.client_profiles')).map((x) => x.id), [cid])
  assert.equal((await rows(U.inviteeA5, 'select purpose from public.consent_events')).length, 3)
  const inv = (await su('select consumed_at from public.invitations where id = $1', [invitation_id])).rows[0]
  assert.ok(inv.consumed_at)

  // Resend invalidates the earlier link.
  const a = (await rows(U.ownerA, 'select * from public.create_invitation($1,$2)', [W.A, 'unverifieda6@example.com']))[0]
  const b = (await rows(U.ownerA, 'select * from public.create_invitation($1,$2)', [W.A, 'unverifieda6@example.com']))[0]
  assert.ok((await su('select revoked_at from public.invitations where id = $1', [a.invitation_id])).rows[0].revoked_at)
  // Unverified email cannot redeem even a live link.
  await denied(as(U.unverifiedA6, 'select public.redeem_invitation($1,$2,true,$3)', [b.token, 'Riley', 'v1']))
  // Owner revokes; link dies.
  await as(U.ownerA, 'update public.invitations set revoked_at = now() where id = $1', [b.invitation_id])
  await su('update auth.users set email_confirmed_at = now() where id = $1', [U.unverifiedA6])
  await denied(as(U.unverifiedA6, 'select public.redeem_invitation($1,$2,true,$3)', [b.token, 'Riley', 'v1']))
  // Expired link.
  const c = (await rows(U.ownerA, 'select * from public.create_invitation($1,$2)', [W.A, 'unverifieda6@example.com']))[0]
  await su("update public.invitations set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = $1", [c.invitation_id])
  await denied(as(U.unverifiedA6, 'select public.redeem_invitation($1,$2,true,$3)', [c.token, 'Riley', 'v1']))
})

test('concurrent redemption of one link creates exactly one membership', async () => {
  const [{ token }] = await rows(U.ownerB, 'select * from public.create_invitation($1,$2)', [W.B, 'outsider@example.com'])
  const results = await Promise.allSettled([1, 2, 3].map(() => as(U.outsider, 'select public.redeem_invitation($1,$2,true,$3)', [token, 'Casey', 'v1'])))
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal((await su("select count(*)::int n from public.memberships where user_id = $1 and workspace_id = $2", [U.outsider, W.B])).rows[0].n, 1)
})

test('invitations stop at the plan capacity', async () => {
  await su("update public.plans set client_places = 2 where code = 'professional'")
  try {
    await assert.rejects(as(U.ownerA, 'select * from public.create_invitation($1,$2)', [W.A, 'over@example.com']), /plan_capacity/)
  } finally {
    await su("update public.plans set client_places = 40 where code = 'professional'")
  }
})

// ---------- platform admin ----------
test('platform admin gets aggregate counts only, and nobody else gets them', async () => {
  const [o] = await rows(U.admin, 'select * from public.platform_overview()')
  assert.equal(Number(o.workspaces_active), 2)
  assert.equal(Object.keys(o).length, 5)
  assert.equal((await rows(U.admin, 'select * from public.client_profiles')).length, 0)
  assert.equal((await rows(U.admin, 'select * from public.metric_observations')).length, 0)
  await assert.rejects(as(U.ownerA, 'select * from public.platform_overview()'), /forbidden/)
})

// ---------- P04: sign-up gate, coach approval, MFA ----------
const hook = async (email) => (await su('select public.hook_before_user_created($1) r', [{ user: { email }, metadata: { name: 'before-user-created' } }])).rows[0].r

test('sign-up is refused unless the email has an open invitation or a coach approval', async () => {
  assert.ok((await hook('stranger@example.com')).error)
  assert.equal((await hook('stranger@example.com')).error.http_code, 403)
  const [{ token }] = await rows(U.ownerA, 'select * from public.create_invitation($1,$2)', [W.A, 'newclient@example.com'])
  assert.deepEqual(await hook('NewClient@Example.com'), {})
  await su("update public.invitations set revoked_at = now() where email = 'newclient@example.com'")
  assert.ok((await hook('newclient@example.com')).error)
  assert.ok(token)
  await su("select public.approve_coach('NewCoach@example.com', 'Fresh Start Coaching')")
  assert.deepEqual(await hook('newcoach@example.com'), {})
})

test('only the founder can approve coaches; API roles cannot call it or read approvals', async () => {
  await denied(as(U.ownerA, "select public.approve_coach('x@example.com', 'X')"))
  await denied(as(U.admin, "select public.approve_coach('x@example.com', 'X')"))
  await denied(as(U.ownerA, 'select * from public.coach_approvals'))
  await denied(as(null, 'select public.hook_before_user_created($1)', [{ user: { email: 'a@example.com' } }]))
})

test('an approved coach claims exactly one workspace and becomes its owner', async () => {
  const coach = id()
  await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [coach, 'newcoach@example.com'])
  await denied(as(U.outsider, 'select public.claim_coach_workspace()'), /approval_invalid/)
  assert.equal((await rows(coach, 'select public.has_coach_approval() ok'))[0].ok, true)
  const [{ claim_coach_workspace: ws }] = await rows(coach, 'select public.claim_coach_workspace()')
  await denied(as(coach, 'select public.claim_coach_workspace()'), /approval_invalid/)
  const m = await rows(coach, 'select * from public.my_memberships()')
  assert.equal(m.length, 1)
  assert.equal(m[0].workspace_id, ws)
  assert.equal(m[0].role, 'owner')
  assert.equal(m[0].needs_mfa, false)
  // The new owner sees nothing from other businesses.
  const seen = await rows(coach, 'select id from public.client_profiles')
  assert.equal(seen.length, 0)
})

test('owners without a second factor (aal1) have no owner access', async () => {
  assert.equal((await rows(U.ownerA, 'select id from public.client_profiles', [], 'aal1')).length, 0)
  await denied(as(U.ownerA, 'select * from public.create_invitation($1,$2)', [W.A, 'z@example.com'], 'aal1'))
  const [m] = await rows(U.ownerA, 'select * from public.my_memberships()', [], 'aal1')
  assert.equal(m.needs_mfa, true)
  await assert.rejects(as(U.admin, 'select * from public.platform_overview()', [], 'aal1'), /forbidden/)
  // Clients do not need MFA in the pilot.
  assert.ok((await rows(U.clientA1, 'select id from public.client_profiles', [], 'aal1')).length === 1)
})

test('an authenticator set up once gives owner and admin access without a code at each sign-in', async () => {
  const before = (await rows(U.ownerA, 'select id from public.client_profiles', [], 'aal2')).length
  // An unfinished set-up (unverified factor) still counts for nothing.
  await su("insert into auth.mfa_factors (user_id, status) values ($1, 'unverified'), ($2, 'unverified')", [U.ownerA, U.admin])
  assert.equal((await rows(U.ownerA, 'select id from public.client_profiles', [], 'aal1')).length, 0)
  await assert.rejects(as(U.admin, 'select * from public.platform_overview()', [], 'aal1'), /forbidden/)
  // Once verified, an aal1 session (email code only) sees what an aal2 session sees.
  await su("update auth.mfa_factors set status = 'verified' where user_id = any($1)", [[U.ownerA, U.admin]])
  try {
    assert.equal((await rows(U.ownerA, 'select id from public.client_profiles', [], 'aal1')).length, before)
    const [m] = await rows(U.ownerA, 'select * from public.my_memberships()', [], 'aal1')
    assert.equal(m.needs_mfa, false)
    assert.equal((await rows(U.admin, 'select * from public.platform_overview()', [], 'aal1')).length, 1)
    // Another person's authenticator does not count for this owner.
    assert.equal((await rows(U.ownerB, 'select id from public.client_profiles', [], 'aal1')).length, 0)
  } finally {
    await su('delete from auth.mfa_factors where user_id = any($1)', [[U.ownerA, U.admin]])
  }
})
