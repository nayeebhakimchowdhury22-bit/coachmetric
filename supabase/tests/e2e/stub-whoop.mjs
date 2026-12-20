// A stand-in for WHOOP's OAuth and v2 API, for local browser tests only (TEST ONLY). The app reaches it
// through WEARABLE_PROVIDER_BASE, which lib/env.ts refuses outside APP_ENV=local and off loopback.
// Every reading is invented and deterministic. Nothing here talks to WHOOP.
//
//   GET  /oauth/oauth2/auth   -> redirects back with ?code (or ?error=access_denied when scope has "deny")
//   POST /oauth/oauth2/token  -> authorization_code and refresh_token grants (refresh rotates)
//   GET  /developer/v2/...    -> profile, body, sleep, recovery, cycle, workout collections and single records
//   DELETE /developer/v2/user/access -> revocation (counted)
//   GET  /__stats             -> what the app called, for assertions
import http from 'node:http'

const PORT = Number(process.env.STUB_WHOOP_PORT ?? 54340)
const DAYS = 30
const stats = { exchanged: 0, refreshed: 0, revoked: 0, calls: 0, bearer: new Set() }
let gen = 1
const live = new Set()

const day = (i) => { const d = new Date(); d.setUTCHours(6, 30, 0, 0); d.setUTCDate(d.getUTCDate() - i); return d }
const H = 3600000
const sleeps = [], recoveries = [], cycles = [], workouts = []
for (let i = 1; i <= DAYS; i++) {
  const end = day(i), start = new Date(end.getTime() - (7 + (i % 3) * 0.5) * H)
  const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
  const total = end - start
  sleeps.push({ id, cycle_id: 1000 + i, user_id: 4242, created_at: end.toISOString(), updated_at: end.toISOString(), start: start.toISOString(), end: end.toISOString(),
    timezone_offset: '+00:00', nap: false, score_state: i === 5 ? 'PENDING_SCORE' : 'SCORED',
    score: i === 5 ? undefined : { stage_summary: { total_in_bed_time_milli: total, total_awake_time_milli: 0.08 * total, total_no_data_time_milli: 0,
      total_light_sleep_time_milli: 0.47 * total, total_slow_wave_sleep_time_milli: 0.2 * total, total_rem_sleep_time_milli: 0.25 * total },
    respiratory_rate: 15.2, sleep_performance_percentage: 88, sleep_consistency_percentage: 80, sleep_efficiency_percentage: 91 } })
  if (i !== 5) recoveries.push({ cycle_id: 1000 + i, sleep_id: id, user_id: 4242, created_at: end.toISOString(), updated_at: end.toISOString(), score_state: 'SCORED',
    score: { user_calibrating: false, recovery_score: 40 + ((i * 7) % 50), resting_heart_rate: 52 + (i % 5), hrv_rmssd_milli: 55 + ((i * 3) % 20) } })
  cycles.push({ id: 1000 + i, user_id: 4242, created_at: end.toISOString(), updated_at: end.toISOString(), start: end.toISOString(), end: new Date(end.getTime() + 20 * H).toISOString(),
    timezone_offset: '+00:00', score_state: 'SCORED', score: { strain: 8 + (i % 9), kilojoule: 9000 + i * 40, average_heart_rate: 70, max_heart_rate: 160 } })
  if (i % 2 === 0) {
    const ws = new Date(end.getTime() + 10 * H)
    workouts.push({ id: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`, user_id: 4242, created_at: ws.toISOString(), updated_at: ws.toISOString(), start: ws.toISOString(),
      end: new Date(ws.getTime() + 0.75 * H).toISOString(), timezone_offset: '+00:00', sport_name: 'weightlifting', score_state: 'SCORED',
      score: { strain: 11.2, average_heart_rate: 128, max_heart_rate: 171, kilojoule: 1500, percent_recorded: 100, zone_durations: {
        zone_zero_milli: 0, zone_one_milli: 600000, zone_two_milli: 900000, zone_three_milli: 900000, zone_four_milli: 300000, zone_five_milli: 0 } } })
  }
}

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
const inWindow = (u, list, key = 'start') => {
  const s = u.searchParams.get('start'), e = u.searchParams.get('end')
  return list.filter((r) => (!s || r[key] >= s) && (!e || r[key] <= e))
}
const page = (u, list) => {
  const all = inWindow(u, list), lim = Math.min(25, Number(u.searchParams.get('limit') ?? 10)), at = Number(u.searchParams.get('nextToken') ?? 0)
  return { records: all.slice(at, at + lim), next_token: at + lim < all.length ? String(at + lim) : null }
}
const body = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)) })
const issue = () => { const t = { access_token: `stub-access-${gen}`, refresh_token: `stub-refresh-${gen}`, expires_in: 3600, scope: 'offline read:recovery read:cycles read:workout read:sleep read:profile read:body_measurement', token_type: 'bearer' }; live.add(t.access_token); gen++; return t }

http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`)
  if (u.pathname === '/__stats') return json(res, 200, { ...stats, bearer: [...stats.bearer] })
  if (u.pathname === '/oauth/oauth2/auth') {
    const back = new URL(u.searchParams.get('redirect_uri'))
    if (u.searchParams.get('client_id') !== 'stub-client-id') { back.searchParams.set('error', 'invalid_client') }
    else if (u.searchParams.has('deny') || process.env.STUB_WHOOP_DENY) back.searchParams.set('error', 'access_denied')
    else back.searchParams.set('code', 'stub-code')
    back.searchParams.set('state', u.searchParams.get('state') ?? '')
    res.writeHead(302, { location: back.toString() }); return res.end()
  }
  if (u.pathname === '/oauth/oauth2/token' && req.method === 'POST') {
    const f = new URLSearchParams(await body(req))
    if (f.get('client_secret') !== 'stub-secret-value') return json(res, 401, { error: 'invalid_client' })
    if (f.get('grant_type') === 'authorization_code' && f.get('code') === 'stub-code') { stats.exchanged++; return json(res, 200, issue()) }
    if (f.get('grant_type') === 'refresh_token' && /^stub-refresh-/.test(f.get('refresh_token') ?? '')) { stats.refreshed++; return json(res, 200, issue()) }
    return json(res, 400, { error: 'invalid_grant' })
  }
  if (u.pathname.startsWith('/developer/')) {
    stats.calls++
    const tok = (req.headers.authorization ?? '').replace(/^Bearer /, '')
    stats.bearer.add(tok.replace(/\d+$/, ''))
    if (!live.has(tok)) return json(res, 401, { error: 'unauthorised' })
    const p = u.pathname.replace('/developer', '')
    if (p === '/v2/user/access' && req.method === 'DELETE') { stats.revoked++; live.delete(tok); res.writeHead(204); return res.end() }
    if (p === '/v2/user/profile/basic') return json(res, 200, { user_id: 4242, email: 'stub@example.com', first_name: 'Stub', last_name: 'Person' })
    if (p === '/v2/user/measurement/body') return json(res, 200, { height_meter: 1.75, weight_kilogram: 78.4, max_heart_rate: 190 })
    if (p === '/v2/activity/sleep') return json(res, 200, page(u, sleeps))
    if (p === '/v2/recovery') return json(res, 200, page(u, recoveries.map((r) => ({ ...r, start: r.created_at }))))
    if (p === '/v2/cycle') return json(res, 200, page(u, cycles))
    if (p === '/v2/activity/workout') return json(res, 200, page(u, workouts))
    let m
    if ((m = p.match(/^\/v2\/activity\/sleep\/(.+)$/))) { const s = sleeps.find((x) => x.id === m[1]); return s ? json(res, 200, s) : json(res, 404, {}) }
    if ((m = p.match(/^\/v2\/cycle\/(\d+)\/recovery$/))) { const r = recoveries.find((x) => x.cycle_id === Number(m[1])); return r ? json(res, 200, r) : json(res, 404, {}) }
    if ((m = p.match(/^\/v2\/cycle\/(\d+)$/))) { const c = cycles.find((x) => x.id === Number(m[1])); return c ? json(res, 200, c) : json(res, 404, {}) }
    if ((m = p.match(/^\/v2\/activity\/workout\/(.+)$/))) { const w = workouts.find((x) => x.id === m[1]); return w ? json(res, 200, w) : json(res, 404, {}) }
  }
  json(res, 404, { error: 'not_found' })
}).listen(PORT, '127.0.0.1', () => console.log(`whoop stub on ${PORT}`))
