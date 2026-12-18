// Client list import tests (P08) against a real, disposable Postgres. Invented names and addresses only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({
  host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329),
  user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 6,
})
const su = (sql, params) => pool.query(sql, params)
async function as(user, sql, params = [], aal = 'aal2') {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal })])
    const r = await c.query(sql, params); await c.query('commit'); return r.rows
  } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
}
const U = {}
let WS, WX
const stage = (user, ws, rows, bytes = 500) => as(user, 'select public.import_stage($1, $2, $3) id', [ws, JSON.stringify(rows), bytes]).then((r) => r[0].id)
const outcomes = async (job) => (await su('select row_no, outcome from public.import_rows where job_id = $1 order by row_no', [job])).rows.map((r) => r.outcome)
const planned = async (ws) => (await su('select count(*)::int n from public.planned_clients where workspace_id = $1', [ws])).rows[0].n
const p = (i) => ({ name: `Person ${i}`, email: `im-person${i}@example.com` })

before(async () => {
  for (const k of ['coach', 'otherCoach', 'existing']) {
    U[k] = crypto.randomUUID()
    await su('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [U[k], `im-${k}@example.com`])
  }
  WS = (await su("insert into public.workspaces (name) values ('Import Coaching') returning id")).rows[0].id
  WX = (await su("insert into public.workspaces (name) values ('Import Other') returning id")).rows[0].id
  for (const w of [WS, WX]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'owner')", [WS, U.coach])
  await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'owner')", [WX, U.otherCoach])
  const m = (await su("insert into public.memberships (workspace_id, user_id, role) values ($1,$2,'client') returning id", [WS, U.existing])).rows[0].id
  await su("insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at) values ($1,$2,'Existing Person',now())", [WS, m])
})
after(async () => { await su('update public.app_controls set imports = false'); await pool.end() })

test('import is off until the founder switches it on', async () => {
  await assert.rejects(stage(U.coach, WS, [p(1)]), /paused/)
  await su('update public.app_controls set imports = true')
})

test('only the owner with MFA can stage, and only for their own business', async () => {
  await assert.rejects(stage(U.otherCoach, WS, [p(1)]), /forbidden/)
  await assert.rejects(stage(U.existing, WS, [p(1)]), /forbidden/)
  await assert.rejects(as(U.coach, 'select public.import_stage($1, $2, 10)', [WS, JSON.stringify([p(1)])], 'aal1'), /forbidden/)
})

test('size and row limits', async () => {
  await assert.rejects(stage(U.coach, WS, []), /import_empty/)
  await assert.rejects(stage(U.coach, WS, Array.from({ length: 201 }, (_, i) => p(i))), /import_too_many_rows/)
  await assert.rejects(stage(U.coach, WS, [p(1)], 102401), /import_too_large/)
})

test('a partly valid file: every row gets a reason, nothing is written until commit', async () => {
  await su("insert into public.invitations (workspace_id, email, token_digest, invited_by, expires_at) select $1, 'im-invited@example.com', sha256('im-inv'::bytea), id, now() + interval '7 days' from public.memberships where workspace_id = $1 and role = 'owner'", [WS])
  const job = await stage(U.coach, WS, [
    p(1), { name: '', email: 'im-x@example.com' }, { name: 'No Email', email: 'not-an-email' },
    { name: 'Person 1 again', email: 'IM-PERSON1@example.com ' }, { name: 'Existing', email: 'im-existing@example.com' },
    { name: 'Invited', email: 'im-invited@example.com' }, { name: 'Person 1', email: 'im-person1b@example.com' },
  ])
  assert.deepEqual(await outcomes(job), ['ok', 'name_missing', 'email_invalid', 'duplicate_in_file', 'already_client', 'already_invited', 'ok'],
    'same name with a different email is a different person, never merged')
  assert.equal(await planned(WS), 0, 'staging writes nothing to the client list')
  // Another business cannot read or commit it.
  assert.equal((await as(U.otherCoach, 'select * from public.import_rows where job_id = $1', [job])).length, 0)
  await assert.rejects(as(U.otherCoach, 'select public.import_commit($1, 2)', [job]), /forbidden/)
  // The confirmation must match the count shown.
  await assert.rejects(as(U.coach, 'select public.import_commit($1, 3)', [job]), /import_count_mismatch/)
  const s = (await as(U.coach, 'select public.import_commit($1, 2) s', [job]))[0].s
  assert.deepEqual([s.input, s.accepted, s.rejected, s.repeat], [7, 2, 5, false])
  assert.equal(await planned(WS), 2)
  assert.equal((await su('select count(*)::int n from public.import_rows where job_id = $1', [job])).rows[0].n, 0, 'staged rows are deleted at commit')
  // Committing again is safe and returns the same result.
  const again = (await as(U.coach, 'select public.import_commit($1, 2) s', [job]))[0].s
  assert.deepEqual([again.accepted, again.repeat], [2, true])
  assert.equal(await planned(WS), 2)
  // No invitations were created by the import.
  assert.equal((await su("select count(*)::int n from public.invitations where workspace_id = $1 and email like 'im-person%'", [WS])).rows[0].n, 0)
})

test('the same file again is all duplicates; cancel writes nothing', async () => {
  const job = await stage(U.coach, WS, [p(1), { name: 'Person 1', email: 'im-person1b@example.com' }])
  assert.deepEqual(await outcomes(job), ['already_planned', 'already_planned'])
  await assert.rejects(as(U.coach, 'select public.import_commit($1, 0)', [job]), /import_empty/)
  await as(U.coach, 'select public.import_cancel($1)', [job])
  assert.equal((await su('select status from public.import_jobs where id = $1', [job])).rows[0].status, 'cancelled')
  await assert.rejects(as(U.coach, 'select public.import_commit($1, 0)', [job]), /import_not_staged/)
})

test('an import that would go over the plan is cut at the free places', async () => {
  const left = (await su('select app.places_left($1) n', [WX])).rows[0].n
  const job = await stage(U.otherCoach, WX, Array.from({ length: left + 2 }, (_, i) => ({ name: `Wide ${i}`, email: `im-wide${i}@example.com` })))
  const o = await outcomes(job)
  assert.equal(o.filter((x) => x === 'ok').length, left)
  assert.deepEqual(o.slice(-2), ['over_capacity', 'over_capacity'])
  await as(U.otherCoach, 'select public.import_cancel($1)', [job])
})

test('two imports staged at once: the second commit sees the first and changes nothing', async () => {
  const a = await stage(U.coach, WS, [p(3), p(4)])
  const b = await stage(U.coach, WS, [p(4), p(5)])
  const [ra, rb] = await Promise.allSettled([
    as(U.coach, 'select public.import_commit($1, 2) s', [a]), as(U.coach, 'select public.import_commit($1, 2) s', [b])])
  const ok = [ra, rb].filter((r) => r.status === 'fulfilled')
  const bad = [ra, rb].filter((r) => r.status === 'rejected')
  assert.equal(ok.length, 1); assert.equal(bad.length, 1)
  assert.match(bad[0].reason.message, /import_changed/)
  const emails = (await su("select email from public.planned_clients where workspace_id = $1 and email in ('im-person3@example.com','im-person4@example.com','im-person5@example.com') order by email", [WS])).rows.map((r) => r.email)
  assert.ok(emails.length === 2, `exactly one import landed: ${emails}`)
})

test('undo removes only what is still planned from that import', async () => {
  const job = await stage(U.coach, WS, [p(6), p(7), p(8)])
  await as(U.coach, 'select public.import_commit($1, 3)', [job])
  // p6 is invited meanwhile (leaves the planned list), p7 removed by hand.
  await as(U.coach, "select * from public.create_invitation($1, 'im-person6@example.com')", [WS])
  const p7 = (await su("select id from public.planned_clients where email = 'im-person7@example.com'")).rows[0].id
  await as(U.coach, 'select public.remove_planned_client($1)', [p7])
  assert.equal((await as(U.coach, 'select public.import_undo($1) n', [job]))[0].n, 1)
  assert.equal((await su("select count(*)::int n from public.invitations where email = 'im-person6@example.com' and revoked_at is null")).rows[0].n, 1, 'the invitation stays')
  await assert.rejects(as(U.coach, 'select public.import_undo($1)', [job]), /import_not_committed/)
  await assert.rejects(as(U.otherCoach, 'select public.remove_planned_client($1)', [p7]), /forbidden/)
})

test('staged rows expire after a day and are cleared', async () => {
  const job = await stage(U.coach, WS, [p(9)])
  await su("update public.import_jobs set expires_at = now() - interval '1 minute' where id = $1", [job])
  await assert.rejects(as(U.coach, 'select public.import_commit($1, 1)', [job]), /import_not_staged/)
  await stage(U.coach, WS, [p(10)])
  assert.equal((await su('select status from public.import_jobs where id = $1', [job])).rows[0].status, 'expired')
  assert.equal((await su('select count(*)::int n from public.import_rows where job_id = $1', [job])).rows[0].n, 0)
})
