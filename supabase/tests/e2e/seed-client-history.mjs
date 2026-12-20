// Four months of invented history for the test client Avery: daily-log entries with gaps, a steps target, and a
// demo WHOOP connection whose nights are complete (times + stages), partial (total only) or missing.
// Everything is synthetic and the device rows are flagged is_demo. TEST ONLY.
import fs from 'node:fs'
import pg from 'pg'

const iso = (d) => d.toISOString().slice(0, 10)
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
// Deterministic pseudo-random, so screenshots and counts don't change between runs.
let seed = 42
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

export async function seedClientHistory(db, ws, who = 'Avery Example', days = 120) {
  const c = (await db.query(`select id from public.client_profiles where workspace_id = $1 and display_name = $2`, [ws, who])).rows[0]
  if (!c) throw new Error('client not found')
  const today = iso(new Date())
  await db.query(`delete from public.metric_observations where client_id = $1`, [c.id])
  await db.query(`delete from public.wearable_connections where client_id = $1`, [c.id])
  await db.query(`update public.client_metric_settings set enabled = true where client_id = $1`, [c.id])
  await db.query(`insert into public.client_metric_settings (workspace_id, client_id, metric_key, enabled) select $1, $2, k, true from unnest(array['weight','steps','sleep_hours','energy','hunger']) k
    where not exists (select 1 from public.client_metric_settings s where s.client_id = $2 and s.metric_key = k)`, [ws, c.id])
  await db.query(`delete from public.client_targets where client_id = $1 and metric_key = 'steps'`, [c.id])
  await db.query(`insert into public.client_targets (workspace_id, client_id, metric_key, target, starts_on, set_by) values ($1, $2, 'steps', 8000, $3, (select id from public.memberships where workspace_id = $1 and role = 'owner' limit 1))`, [ws, c.id, addDays(today, -days)])

  const rows = []
  let kg = 82.4
  for (let i = days; i >= 1; i--) { // yesterday and before; today is left for the test to log
    const d = addDays(today, -i)
    const off = rnd() < 0.18 // about one day in six not logged at all
    if (off) continue
    kg += (rnd() - 0.56) * 0.35
    rows.push([d, 'weight', Math.round(kg * 10) / 10])
    if (rnd() > 0.15) rows.push([d, 'steps', Math.round(5200 + rnd() * 6400)])
    if (i % 9 !== 0) rows.push([d, 'sleep_hours', Math.round((6 + rnd() * 2.2) * 2) / 2])
    rows.push([d, 'energy', 2 + Math.round(rnd() * 3)])
    rows.push([d, 'hunger', 1 + Math.round(rnd() * 3)])
  }
  // Past the app's 30-day edit window, so the date check is bypassed for this test insert only.
  const cn = await db.connect()
  try {
    await cn.query('begin'); await cn.query('set local session_replication_role = replica')
    await cn.query(`insert into public.metric_observations (workspace_id, client_id, metric_key, local_date, value)
      select $1, $2, k, d::date, v from unnest($3::text[], $4::text[], $5::numeric[]) as t(d, k, v)`,
    [ws, c.id, rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2])])
    await cn.query('commit')
  } finally { cn.release() }

  // Demo device: 30 nights. Nights 1-20 complete, 21-25 total only, the rest missing. Steps only on days the log skipped.
  const conn = (await db.query(`insert into public.wearable_connections (workspace_id, client_id, provider, status, provider_user_id, device_name, granted_scopes, time_zone, is_demo,
      created_at, connected_at, last_attempt_at, last_success_at, failure_count, backfilled_at)
    values ($1, $2, 'whoop', 'active', 'demo-avery', 'WHOOP 5.0', '{read:sleep,read:recovery,read:cycles}', 'Europe/London', true, now() - interval '31 days', now() - interval '31 days', now() - interval '20 minutes', now() - interval '20 minutes', 0, now() - interval '31 days')
    returning id`, [ws, c.id])).rows[0].id
  await db.query(`insert into public.wearable_metric_prefs (workspace_id, client_id, metric_key, import_on, share_on, updated_at)
    select $1, $2, k, true, true, now() from unnest(array['sleep_total','sleep_deep','sleep_light','sleep_rem','sleep_awake','resting_hr','hrv_rmssd','steps']) k
    on conflict (client_id, metric_key) do nothing`, [ws, c.id])
  const obs = []
  for (let n = 1; n <= 30; n++) {
    const d = addDays(today, -n + 1) // the night that ends on this date
    if (n > 25) continue
    const bed = new Date(`${addDays(d, -1)}T22:${String(10 + Math.floor(rnd() * 45)).padStart(2, '0')}:00Z`)
    const total = Math.round(380 + rnd() * 90)
    const wake = new Date(bed.getTime() + (total + 25) * 60000)
    obs.push([d, 'sleep_total', total, 'min', bed.toISOString(), wake.toISOString(), `s${n}`])
    if (n <= 20) {
      const deep = Math.round(total * 0.2), rem = Math.round(total * 0.23), awake = 25
      obs.push([d, 'sleep_deep', deep, 'min', bed.toISOString(), wake.toISOString(), `s${n}`])
      obs.push([d, 'sleep_rem', rem, 'min', bed.toISOString(), wake.toISOString(), `s${n}`])
      obs.push([d, 'sleep_light', total - deep - rem, 'min', bed.toISOString(), wake.toISOString(), `s${n}`])
      obs.push([d, 'sleep_awake', awake, 'min', bed.toISOString(), wake.toISOString(), `s${n}`])
      obs.push([d, 'resting_hr', 52 + Math.round(rnd() * 6), 'bpm', wake.toISOString(), null, `r${n}`])
      obs.push([d, 'hrv_rmssd', 48 + Math.round(rnd() * 22), 'ms', wake.toISOString(), null, `r${n}`])
    }
  }
  for (const [d, metric, val, unit, at, end, rec] of obs) {
    await db.query(`insert into public.wearable_observations (workspace_id, client_id, connection_id, provider, source_device, metric_key, original_value, original_unit,
        value, unit, measured_at, measured_end, utc_offset_minutes, client_time_zone, local_date, synced_at, provider_record_id, provider_updated_at, quality, details, is_demo)
      values ($1, $2, $3, 'whoop', 'WHOOP 5.0', $4, $5, $6, $5, $6, $7, $8, 0, 'Europe/London', $9, now(), $10, now(), 'valid', null, true)`,
    [ws, c.id, conn, metric, val, unit, at, end, d, rec])
  }
  return { client: c.id, today, entries: rows.length, nights: 25 }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { ws } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
  const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
  console.log(await seedClientHistory(db, ws))
  await db.end()
}
