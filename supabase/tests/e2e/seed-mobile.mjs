// Invented data for the phone redesign: Avery on a three-day programme (yesterday's session done, so Day 3 is next)
// with a WHOOP body weight waiting to be confirmed today. Builds on seed-client-history.mjs. TEST ONLY.
import { seedClientHistory } from './seed-client-history.mjs'

export async function seedMobile(db, ws, sessionNames = ['Day 1: Lower strength', 'Day 2: Upper strength', 'Day 3: Conditioning and mobility']) {
  const { client } = await seedClientHistory(db, ws)
  const owner = (await db.query("select user_id from public.memberships where workspace_id = $1 and role = 'owner'", [ws])).rows[0].user_id
  const asCoach = async (sql, args) => {
    const c = await db.connect()
    try {
      await c.query('begin'); await c.query('set local role authenticated')
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: owner, aal: 'aal2' })])
      const r = await c.query(sql, args); await c.query('commit'); return r.rows
    } finally { c.release() }
  }
  const builtin = (await db.query('select id, name from public.exercises where workspace_id is null and catalogue_id is null order by name')).rows
  const by = (n) => builtin.find((e) => e.name === n)
  const own = (await db.query("insert into public.exercises (workspace_id, source, name, cues, muscle_group, equipment) values ($1, 'workspace', 'Kettlebell deadlift', 'Hinge, don''t squat.', 'legs', 'kettlebell') returning id, name", [ws])).rows[0]
  const picks = [own, by('DB row'), by('Goblet squat'), by('Push-up'), by('Hip thrust'), by('Walking lunge'), by('Plank')].filter(Boolean)
  const swapFor = by('Seated cable row')
  const row = (e, i) => ({ exercise_id: e.id, sets: i < 5 ? 3 : 2, rep_low: 10, rep_high: 12, start_kg: i === 0 ? 16 : null, load_unit: 'kg', effort_kind: 'rir', effort: 2,
    rest_seconds: 75, tempo: null, alternatives: i === 1 && swapFor ? [swapFor.id] : [], note: i === 1 ? 'Keep your hips level.' : null })
  const version = (await asCoach("select public.save_programme($1, null, 'Strong foundations', $2::jsonb, true) id", [ws, JSON.stringify(sessionNames.map((name) => ({ name, exercises: picks.map(row) })))]))[0].id
  await asCoach('select public.assign_programme($1, $2, app.local_today($3))', [client, version, ws])
  const sessions = (await db.query('select id, name from public.programme_sessions where version_id = $1 order by position', [version])).rows
  await db.query('insert into public.workout_logs (workspace_id, client_id, session_id, version_id, local_date, client_request_id) values ($1, $2, $3, $4, app.local_today($1) - 1, gen_random_uuid())', [ws, client, sessions[1].id, version])
  const connection = (await db.query('select id from public.wearable_connections where client_id = $1', [client])).rows[0].id
  await db.query("insert into public.wearable_metric_prefs (workspace_id, client_id, metric_key, import_on, share_on, updated_at) values ($1, $2, 'weight', true, true, now()) on conflict do nothing", [ws, client])
  await db.query("update public.wearable_metric_prefs set import_on = (metric_key = 'weight'), share_on = (metric_key = 'weight') where client_id = $1 and metric_key in ('weight', 'sleep_total', 'steps')", [client])
  await db.query(`insert into public.wearable_observations (workspace_id, client_id, connection_id, provider, source_device, metric_key, original_value, original_unit, value, unit, measured_at, utc_offset_minutes, client_time_zone, local_date, synced_at, provider_record_id, provider_updated_at, quality, is_demo)
    values ($1, $2, $3, 'whoop', 'WHOOP 5.0', 'weight', 80.6, 'kg', 80.6, 'kg', now(), 0, 'Europe/London', app.local_today($1), now(), 'w1', now(), 'valid', true)`, [ws, client, connection])
  return { client, version, sessions, exercises: picks, sets: 19 }
}
