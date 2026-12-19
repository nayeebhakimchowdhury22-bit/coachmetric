// TEST ONLY. Times the queries behind Today, Clients and a client profile for a coach with a large
// synthetic roster, through row-level security exactly as the app runs them. Run after reset.sh.
//   node supabase/tests/e2e/bench-roster.mjs [--seed]   (--seed adds 150 invented clients first)
import fs from 'node:fs'
import pg from 'pg'
import { seedRoster } from './seed-roster.mjs'

const { ws } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: process.env.E2E_DB || 'cm_e2e', max: 2 })
if (process.argv.includes('--seed')) await seedRoster(db, ws, 150)
const coach = (await db.query("select m.user_id from public.memberships m where m.workspace_id = $1 and m.role = 'owner'", [ws])).rows[0].user_id
const client = (await db.query("select m.user_id, cp.id from public.memberships m join public.client_profiles cp on cp.membership_id = m.id where m.workspace_id = $1 and m.role = 'client' and m.status = 'active' order by cp.created_at limit 1", [ws])).rows[0]
const sample = (await db.query('select id from public.client_profiles where workspace_id = $1 order by id limit 1 offset 40', [ws])).rows[0].id

async function timed(user, aal, sql, params) {
  const c = await db.connect()
  try {
    await c.query('begin'); await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, aal, role: 'authenticated' })])
    const t = performance.now()
    const r = await c.query(sql, params)
    const ms = performance.now() - t
    await c.query('rollback')
    return { ms, rows: r.rowCount }
  } finally { c.release() }
}

const Q = [
  ['coach', 'clients: all profiles', 'select id, display_name, archived_at from public.client_profiles where workspace_id = $1', [ws]],
  ['coach', 'clients: coach_client_list page', 'select * from public.coach_client_list($1, false, null, null, 50)', [ws]],
  ['coach', 'today: review queue', 'select * from public.review_queue($1, 99)', [ws]],
  ['coach', 'today: 12 weeks of check-ins', "select client_id, week_start from public.weekly_checkins where workspace_id = $1 and week_start >= current_date - 84", [ws]],
  ['coach', 'today: waiting check-ins', 'select c.id from public.weekly_checkins c left join public.checkin_reviews r on r.checkin_id = c.id where c.workspace_id = $1 and r.checkin_id is null', [ws]],
  ['coach', 'today: 30 days of daily metrics', "select client_id, local_date, value from public.metric_observations where workspace_id = $1 and local_date >= current_date - 30", [ws]],
  ['coach', 'today: workouts this fortnight', "select client_id, local_date from public.workout_logs where workspace_id = $1 and local_date >= current_date - 14", [ws]],
  ['coach', 'clients: open actions and phases', 'select a.client_id from public.client_actions a where a.workspace_id = $1 and a.completed_at is null union all select p.client_id from public.client_phases p where p.workspace_id = $1 and p.ends_on is null', [ws]],
  ['coach', 'clients: programme assignments', 'select client_id from public.programme_assignments where workspace_id = $1 and ends_on is null', [ws]],
  ['coach', 'profile: one client, 120 days of metrics', 'select local_date, value from public.metric_observations where workspace_id = $1 and client_id = $2', [ws, sample]],
  ['coach', 'profile: one client, check-in answers', 'select a.* from public.checkin_answers a join public.weekly_checkins c on c.id = a.checkin_id where c.workspace_id = $1 and c.client_id = $2', [ws, sample]],
  ['coach', 'profile: one client, set logs', 'select s.* from public.set_logs s join public.workout_logs w on w.id = s.workout_id where w.workspace_id = $1 and w.client_id = $2', [ws, sample]],
  ['client', 'client: own 120 days of metrics', 'select local_date, value from public.metric_observations where workspace_id = $1', [ws]],
  ['client', 'client: own check-ins', 'select id from public.weekly_checkins where workspace_id = $1', [ws]],
]

const out = []
for (const [who, name, sql, params] of Q) {
  const [u, aal] = who === 'coach' ? [coach, 'aal2'] : [client.user_id, 'aal1']
  const runs = []
  for (let i = 0; i < 7; i++) runs.push(await timed(u, aal, sql, params))
  const ms = runs.map((r) => r.ms).sort((a, b) => a - b)
  out.push({ query: name, rows: runs[0].rows, median_ms: +ms[3].toFixed(1) })
}
console.table(out)
console.log('total median ms:', out.reduce((n, r) => n + r.median_ms, 0).toFixed(1))
if (process.env.BENCH_OUT) fs.writeFileSync(process.env.BENCH_OUT, JSON.stringify(out, null, 1))
await db.end()
