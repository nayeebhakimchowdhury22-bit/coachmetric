// Roster speed-up (migration 0026): the faster read rules must show exactly the rows the old rules showed.
// For every rewritten table and a spread of people (owners in sessions with and without an authenticator code, clients,
// former clients, other coaches, outsiders, a suspended workspace), compare what the person now sees through
// row-level security with what the old rule, evaluated directly, would have let them see.
// Named to run last, so it also checks against everything the other test files left in the database.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: +(process.env.PGPORT || 54329), user: process.env.PGUSER || 'postgres', database: process.env.PGDATABASE || 'cm_test', max: 4 })
const su = (sql, params) => pool.query(sql, params)

const SELF = (t) => `app.is_owner(${t}.workspace_id) or ${t}.client_id = app.my_client(${t}.workspace_id)`
const OLD = {
  board_rsvps: SELF('board_rsvps'), board_votes: SELF('board_votes'), checkin_skip_requests: SELF('checkin_skip_requests'),
  client_actions: SELF('client_actions'), client_metric_settings: SELF('client_metric_settings'), client_phases: SELF('client_phases'),
  client_targets: SELF('client_targets'), consent_events: SELF('consent_events'), habit_assignments: SELF('habit_assignments'),
  habit_entries: SELF('habit_entries'), habit_unlocks: SELF('habit_unlocks'), intake_submissions: SELF('intake_submissions'),
  metric_observations: SELF('metric_observations'), session_rules: SELF('session_rules'), weekly_checkins: SELF('weekly_checkins'),
  workout_logs: SELF('workout_logs'),
  board_recipients: 'app.is_owner(board_recipients.workspace_id)', import_jobs: 'app.is_owner(import_jobs.workspace_id)',
  import_rows: 'app.is_owner(import_rows.workspace_id)', invitations: 'app.is_owner(invitations.workspace_id)',
  planned_clients: 'app.is_owner(planned_clients.workspace_id)', review_drafts: 'app.is_owner(review_drafts.workspace_id)',
  workspace_subscriptions: 'app.is_owner(workspace_subscriptions.workspace_id)',
  client_profiles: 'app.is_owner(client_profiles.workspace_id) or client_profiles.id = app.my_client(client_profiles.workspace_id)',
  programme_assignments: 'app.is_owner(programme_assignments.workspace_id) or programme_assignments.client_id = app.my_client(programme_assignments.workspace_id)',
  programmes: `app.is_owner(programmes.workspace_id) or exists (select 1 from public.programme_versions v where v.programme_id = programmes.id and app.assigned_version(v.workspace_id, v.id))`,
  programme_versions: 'app.is_owner(programme_versions.workspace_id) or app.assigned_version(programme_versions.workspace_id, programme_versions.id)',
  programme_sessions: 'app.is_owner(programme_sessions.workspace_id) or app.assigned_version(programme_sessions.workspace_id, programme_sessions.version_id)',
  session_exercises: `app.is_owner(session_exercises.workspace_id) or exists (select 1 from public.programme_sessions s where s.id = session_exercises.session_id and app.assigned_version(s.workspace_id, s.version_id))`,
  board_items: `app.is_owner(board_items.workspace_id) or (board_items.status = 'published' and app.board_open_to_me(board_items.workspace_id, board_items.id, board_items.audience))`,
  habits: `app.is_owner(habits.workspace_id) or exists (select 1 from public.habit_assignments a where a.habit_id = habits.id and a.client_id = app.my_client(a.workspace_id))`,
  rights_requests: 'rights_requests.requested_by = auth.uid() or app.is_owner(rights_requests.workspace_id)',
  memberships: `(memberships.user_id = auth.uid() and app.membership_id(memberships.workspace_id, array['owner','client']::public.member_role[]) = memberships.id) or app.is_owner(memberships.workspace_id)`,
  notifications: `notifications.recipient_id = app.membership_id(notifications.workspace_id, array['owner','client']::public.member_role[])`,
  workspaces: `app.membership_id(workspaces.id, array['owner','client']::public.member_role[]) is not null`,
}

// Invitations are readable column by column (the token never is), so they are compared by id.
const ROW = (table) => (table === 'invitations' ? 't.id::text' : 't::text')
// What a person sees now, through row-level security, as a fingerprint of the rows.
async function seenNow(user, aal, table) {
  const c = await pool.connect()
  try {
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal })])
    const r = await c.query(`select count(*)::int n, md5(coalesce(string_agg(${ROW(table)}, '|' order by ${ROW(table)}), '')) h from public.${table} t`)
    await c.query('rollback'); return r.rows[0]
  } finally { c.release() }
}
// What the old rule allows, evaluated directly (as the table owner, so row-level security is not applied twice).
async function seenBefore(user, aal, table) {
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal })])
    const r = await c.query(`select count(*)::int n, md5(coalesce(string_agg(${ROW(table)}, '|' order by ${ROW(table)}), '')) h from public.${table} t where ${OLD[table].replaceAll(`${table}.`, 't.')}`)
    await c.query('rollback'); return r.rows[0]
  } finally { c.release() }
}

const P = {}
before(async () => {
  // A small fixture of its own, so the file also proves something when run alone.
  const u = async (k) => { P[k] = (await su("insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), $1, now()) returning id", [`eq-${k}-${Date.now()}@example.com`])).rows[0].id }
  for (const k of ['owner', 'client', 'former', 'archived', 'other', 'outsider', 'suspendedOwner']) await u(k)
  const ws = async (name, status = 'active') => (await su('insert into public.workspaces (name, status) values ($1, $2) returning id', [name, status])).rows[0].id
  const A = await ws('Equivalence A'), Bw = await ws('Equivalence B'), S = await ws('Equivalence Suspended', 'suspended')
  for (const w of [A, Bw, S]) await su("insert into public.workspace_subscriptions (workspace_id, plan, status) values ($1, 'professional', 'trialing')", [w])
  const member = async (w, user, role, status = 'active') => (await su('insert into public.memberships (workspace_id, user_id, role, status) values ($1,$2,$3,$4) returning id', [w, user, role, status])).rows[0].id
  await member(A, P.owner, 'owner'); await member(Bw, P.other, 'owner'); await member(S, P.suspendedOwner, 'owner')
  const client = async (user, name, status = 'active', archived = false) => {
    const mid = await member(A, user, 'client', status)
    const id = (await su(`insert into public.client_profiles (workspace_id, membership_id, display_name, adult_declared_at, archived_at) values ($1,$2,$3,now(),${archived ? 'now()' : 'null'}) returning id`, [A, mid, name])).rows[0].id
    await su("insert into public.client_metric_settings (workspace_id, client_id, metric_key) select $1, $2, key from public.metric_definitions order by key limit 1", [A, id])
    await su("insert into public.notifications (workspace_id, recipient_id, kind, event_key, channel) values ($1, $2, 'client_joined', $3, 'in_app')", [A, mid, `eq:${id}`]).catch(() => {})
    return id
  }
  await client(P.client, 'Eq Client'); await client(P.former, 'Eq Former', 'removed'); await client(P.archived, 'Eq Archived', 'active', true)
})
after(() => pool.end())

test('every rewritten read rule shows exactly what the old rule showed', async () => {
  // Fixture people, plus up to 40 others the earlier test files created.
  const others = (await su(`select distinct user_id from public.memberships where user_id <> all($1::uuid[]) order by user_id limit 40`, [Object.values(P)])).rows.map((r) => r.user_id)
  const people = [...Object.values(P), ...others]
  let compared = 0
  const mismatches = []
  for (const table of Object.keys(OLD)) {
    for (const user of people) {
      for (const aal of ['aal1', 'aal2']) {
        const [now, was] = [await seenNow(user, aal, table), await seenBefore(user, aal, table)]
        compared++
        if (now.h !== was.h) mismatches.push(`${table} ${user} ${aal}: now ${now.n} rows, before ${was.n}`)
      }
    }
  }
  assert.deepEqual(mismatches, [])
  assert.ok(compared > Object.keys(OLD).length * 14, `compared ${compared}`)
})

test('the new rules really are in place, and still refuse outsiders', async () => {
  const pol = (await su("select qual from pg_policies where schemaname = 'public' and tablename = 'metric_observations' and policyname = 'owner_or_self_read'")).rows[0].qual
  assert.match(pol, /owned_workspaces/)
  assert.equal((await seenNow(P.outsider, 'aal2', 'client_profiles')).n, 0)
  assert.equal((await seenNow(P.suspendedOwner, 'aal2', 'workspaces')).n, 0)
  // An owner sees their clients whether or not the session used an authenticator (migration 0043).
  const a = await seenNow(P.owner, 'aal1', 'client_profiles'), b = await seenNow(P.owner, 'aal2', 'client_profiles')
  assert.equal(a.n, 3); assert.equal(b.n, 3)
  // A removed client sees nothing of theirs; an archived one still sees their history.
  assert.equal((await seenNow(P.former, 'aal1', 'client_metric_settings')).n, 0)
  assert.equal((await seenNow(P.archived, 'aal1', 'client_metric_settings')).n, 1)
})
