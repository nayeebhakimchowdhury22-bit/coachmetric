// WHOOP API v2 (developer.whoop.com). OAuth 2.0 authorisation code flow with a confidential client
// (client secret on the server; WHOOP does not document PKCE), refresh tokens via the "offline" scope
// (WHOOP rotates the refresh token on every refresh), v2 webhooks signed with HMAC-SHA256.
//
// Endpoints used (base https://api.prod.whoop.com/developer):
//   GET /v2/user/profile/basic, GET /v2/user/measurement/body, DELETE /v2/user/access
//   GET /v2/activity/sleep[/{id}], GET /v2/recovery, GET /v2/cycle/{id}/recovery, GET /v2/cycle[/{id}]
//   GET /v2/activity/workout[/{id}]
// Collections page with limit (max 25), start, end and nextToken.
import { createHmac } from 'node:crypto'
import { whoopScopes, type MetricKey } from '../catalogue.ts'
import { callJson, form } from '../http.ts'
import { localDate, localMinutes, parseOffset } from '../time.ts'
import { safeEqual } from '../crypto.ts'
import { ProviderError, type EventResult, type Http, type ObsRow, type OAuthProvider, type ProviderConfig, type Tokens, type Window } from './types.ts'

const AUTH = 'https://api.prod.whoop.com/oauth/oauth2/auth'
const TOKEN = 'https://api.prod.whoop.com/oauth/oauth2/token'
const API = 'https://api.prod.whoop.com/developer'
// Local tests point these at a stand-in server (WEARABLE_PROVIDER_BASE, refused outside APP_ENV=local).
const at = (cfg: ProviderConfig, url: string) => (cfg.base ? url.replace('https://api.prod.whoop.com', cfg.base) : url)

type ScoreState = 'SCORED' | 'PENDING_SCORE' | 'UNSCORABLE'
export type WhoopSleep = {
  id: string; cycle_id: number; user_id: number; created_at: string; updated_at: string; start: string; end: string
  timezone_offset: string | null; nap: boolean; score_state: ScoreState
  score?: {
    stage_summary: { total_in_bed_time_milli: number; total_awake_time_milli: number; total_no_data_time_milli: number
      total_light_sleep_time_milli: number; total_slow_wave_sleep_time_milli: number; total_rem_sleep_time_milli: number }
    respiratory_rate?: number | null; sleep_performance_percentage?: number | null
    sleep_consistency_percentage?: number | null; sleep_efficiency_percentage?: number | null
  }
}
export type WhoopRecovery = {
  cycle_id: number; sleep_id: string; user_id: number; created_at: string; updated_at: string; score_state: ScoreState
  score?: { user_calibrating: boolean; recovery_score: number; resting_heart_rate: number; hrv_rmssd_milli: number }
}
export type WhoopWorkout = {
  id: string; user_id: number; created_at: string; updated_at: string; start: string; end: string; timezone_offset: string | null
  sport_name?: string | null; score_state: ScoreState
  score?: { strain: number; average_heart_rate: number; max_heart_rate: number; kilojoule: number
    zone_durations?: { zone_zero_milli?: number; zone_one_milli?: number; zone_two_milli?: number; zone_three_milli?: number; zone_four_milli?: number; zone_five_milli?: number } }
}
export type WhoopCycle = {
  id: number; user_id: number; created_at: string; updated_at: string; start: string; end: string | null; timezone_offset: string | null
  score_state: ScoreState; score?: { strain: number; kilojoule: number; average_heart_rate: number; max_heart_rate: number }
}
type Page<T> = { records: T[]; next_token?: string | null }

const DEVICE = 'WHOOP'
const min = (ms: number) => Math.round((ms / 60000) * 10) / 10
const kcal = (kj: number) => Math.round(kj / 4.184)
const q = (s: ScoreState): ObsRow['quality'] => (s === 'SCORED' ? 'valid' : s === 'PENDING_SCORE' ? 'pending' : 'unscorable')

// --- Normalisation (pure) ---------------------------------------------------------------------------------

export function sleepRows(s: WhoopSleep, tz: string): ObsRow[] {
  const off = parseOffset(s.timezone_offset)
  const base = { at: s.start, end: s.end, offset: off, tz, date: localDate(s.end, off, tz), record: `sleep:${s.id}`, updated: s.updated_at, device: DEVICE }
  const row = (metric: MetricKey, value: number | null, original: number | null, unit: string | null, quality = q(s.score_state), details: ObsRow['details'] = null): ObsRow =>
    ({ ...base, metric, value, original_value: original, original_unit: unit, quality, details })
  if (s.score_state !== 'SCORED' || !s.score) return [row(s.nap ? 'sleep_nap' : 'sleep_total', null, null, null)]
  const st = s.score.stage_summary
  const asleep = st.total_light_sleep_time_milli + st.total_slow_wave_sleep_time_milli + st.total_rem_sleep_time_milli
  if (s.nap) return [row('sleep_nap', min(asleep), asleep, 'ms')]
  const out: ObsRow[] = [
    row('sleep_total', min(asleep), asleep, 'ms', 'valid', { bed: localMinutes(s.start, off, tz), wake: localMinutes(s.end, off, tz) }),
    row('sleep_rem', min(st.total_rem_sleep_time_milli), st.total_rem_sleep_time_milli, 'ms'),
    row('sleep_deep', min(st.total_slow_wave_sleep_time_milli), st.total_slow_wave_sleep_time_milli, 'ms'),
    row('sleep_light', min(st.total_light_sleep_time_milli), st.total_light_sleep_time_milli, 'ms'),
    row('sleep_awake', min(st.total_awake_time_milli), st.total_awake_time_milli, 'ms'),
  ]
  const pct = (metric: MetricKey, v: number | null | undefined) => { if (typeof v === 'number') out.push(row(metric, Math.round(v * 10) / 10, v, '%')) }
  pct('sleep_efficiency', s.score.sleep_efficiency_percentage)
  pct('sleep_consistency', s.score.sleep_consistency_percentage)
  if (typeof s.score.respiratory_rate === 'number') out.push(row('respiratory_rate', Math.round(s.score.respiratory_rate * 10) / 10, s.score.respiratory_rate, 'breaths/min'))
  return out
}

// A recovery belongs to the morning its sleep ended. Without the sleep (outside the window), its creation time is used.
export function recoveryRows(r: WhoopRecovery, sleep: Pick<WhoopSleep, 'end' | 'timezone_offset'> | undefined, tz: string): ObsRow[] {
  const off = sleep ? parseOffset(sleep.timezone_offset) : null
  const when = sleep?.end ?? r.created_at
  const base = { at: when, end: null, offset: off, tz, date: localDate(when, off, tz), record: `recovery:${r.sleep_id}`, updated: r.updated_at, device: DEVICE }
  if (r.score_state !== 'SCORED' || !r.score) return [{ ...base, metric: 'recovery_score', value: null, original_value: null, original_unit: null, quality: q(r.score_state) }]
  const qual: ObsRow['quality'] = r.score.user_calibrating ? 'calibrating' : 'valid'
  return [
    { ...base, metric: 'recovery_score', value: r.score.recovery_score, original_value: r.score.recovery_score, original_unit: '%', quality: qual },
    { ...base, metric: 'resting_hr', value: r.score.resting_heart_rate, original_value: r.score.resting_heart_rate, original_unit: 'bpm', quality: qual },
    { ...base, metric: 'hrv_rmssd', value: Math.round(r.score.hrv_rmssd_milli * 10) / 10, original_value: r.score.hrv_rmssd_milli, original_unit: 'ms', quality: qual },
  ]
}

export function workoutRows(w: WhoopWorkout, tz: string): ObsRow[] {
  const off = parseOffset(w.timezone_offset)
  const durMs = new Date(w.end).getTime() - new Date(w.start).getTime()
  const base = { at: w.start, end: w.end, offset: off, tz, date: localDate(w.start, off, tz), record: `workout:${w.id}`, updated: w.updated_at, device: DEVICE }
  const z = w.score?.zone_durations
  const zones = z ? [z.zone_zero_milli, z.zone_one_milli, z.zone_two_milli, z.zone_three_milli, z.zone_four_milli, z.zone_five_milli].map((v) => min(v ?? 0)) : null
  const out: ObsRow[] = [{ ...base, metric: 'workout_duration', value: min(Math.max(0, durMs)), original_value: durMs, original_unit: 'ms', quality: 'valid',
    details: { sport: (w.sport_name ?? 'activity').slice(0, 40), ...(zones ? { zones } : {}) } }]
  if (w.score_state === 'SCORED' && w.score) {
    out.push(
      { ...base, metric: 'workout_avg_hr', value: w.score.average_heart_rate, original_value: w.score.average_heart_rate, original_unit: 'bpm', quality: 'valid' },
      { ...base, metric: 'workout_max_hr', value: w.score.max_heart_rate, original_value: w.score.max_heart_rate, original_unit: 'bpm', quality: 'valid' },
      { ...base, metric: 'workout_energy', value: kcal(w.score.kilojoule), original_value: w.score.kilojoule, original_unit: 'kJ', quality: 'valid' },
      { ...base, metric: 'training_strain', value: Math.round(w.score.strain * 10) / 10, original_value: w.score.strain, original_unit: 'strain', quality: 'valid' },
    )
  }
  return out
}

// A cycle with no end is still running (or was abandoned when the strap stopped recording): its strain and
// energy are partial, so it is skipped until WHOOP closes it and the next sync picks it up.
export function cycleRows(c: WhoopCycle, tz: string): ObsRow[] {
  if (c.score_state !== 'SCORED' || !c.score || !c.end) return []
  const off = parseOffset(c.timezone_offset)
  const base = { at: c.start, end: c.end, offset: off, tz, date: localDate(c.start, off, tz), record: `cycle:${c.id}`, updated: c.updated_at, device: DEVICE }
  return [
    { ...base, metric: 'day_strain', value: Math.round(c.score.strain * 10) / 10, original_value: c.score.strain, original_unit: 'strain', quality: 'valid' },
    { ...base, metric: 'total_energy', value: kcal(c.score.kilojoule), original_value: c.score.kilojoule, original_unit: 'kJ', quality: 'valid' },
  ]
}

export function bodyRows(b: { weight_kilogram?: number | null }, now: Date, tz: string): ObsRow[] {
  if (typeof b.weight_kilogram !== 'number') return []
  const date = localDate(now, null, tz)
  return [{ metric: 'weight', value: Math.round(b.weight_kilogram * 10) / 10, original_value: b.weight_kilogram, original_unit: 'kg', at: now.toISOString(),
    offset: null, tz, date, record: `body:${date}`, updated: null, quality: 'valid', device: DEVICE, details: { entered_in: 'WHOOP profile' } }]
}

// --- Webhook signature ------------------------------------------------------------------------------------

// base64(HMAC-SHA256(client secret, timestamp header + raw body)). Old timestamps are refused (replay).
export function verifyWhoopSignature(o: { secret: string; signature: string | null; timestamp: string | null; body: string; now?: number; toleranceMs?: number }): boolean {
  if (!o.signature || !o.timestamp || !/^\d{10,16}$/.test(o.timestamp)) return false
  const ts = Number(o.timestamp)
  if (Math.abs((o.now ?? Date.now()) - ts) > (o.toleranceMs ?? 5 * 60 * 1000)) return false
  const expected = createHmac('sha256', o.secret).update(o.timestamp + o.body).digest('base64')
  return safeEqual(expected, o.signature)
}

// --- API -----------------------------------------------------------------------------------------------------

function tokens(r: { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string }): Tokens {
  if (!r?.access_token) throw new ProviderError('bad_response')
  return { access: r.access_token, refresh: r.refresh_token ?? null, expiresAt: typeof r.expires_in === 'number' ? new Date(Date.now() + r.expires_in * 1000).toISOString() : null,
    scopes: typeof r.scope === 'string' ? r.scope.split(' ').filter(Boolean) : null }
}

async function collect<T>(cfg: ProviderConfig, http: Http, access: string, path: string, w: Window, maxPages = 20): Promise<T[]> {
  const out: T[] = []
  let next: string | null | undefined
  for (let p = 0; p < maxPages; p++) {
    const u = new URL(at(cfg, `${API}${path}`))
    u.searchParams.set('limit', '25'); u.searchParams.set('start', w.from.toISOString()); u.searchParams.set('end', w.to.toISOString())
    if (next) u.searchParams.set('nextToken', next)
    const page = await callJson<Page<T>>(http, u.toString(), { headers: { authorization: `Bearer ${access}` } })
    out.push(...(page.records ?? []))
    next = page.next_token
    if (!next) break
  }
  return out
}
const get = <T>(cfg: ProviderConfig, http: Http, access: string, path: string) =>
  callJson<T>(http, at(cfg, `${API}${path}`), { headers: { authorization: `Bearer ${access}` } })

const wants = (metrics: Set<MetricKey>, ...keys: MetricKey[]) => keys.some((k) => metrics.has(k))
const SLEEP: MetricKey[] = ['sleep_total', 'sleep_rem', 'sleep_deep', 'sleep_light', 'sleep_awake', 'sleep_efficiency', 'sleep_consistency', 'sleep_nap', 'respiratory_rate']
const RECOVERY: MetricKey[] = ['recovery_score', 'resting_hr', 'hrv_rmssd']
const WORKOUT: MetricKey[] = ['workout_duration', 'workout_avg_hr', 'workout_max_hr', 'workout_energy', 'training_strain']
const CYCLE: MetricKey[] = ['day_strain', 'total_energy']
const keep = (rows: ObsRow[], metrics: Set<MetricKey>) => rows.filter((r) => metrics.has(r.metric))

export const whoop: OAuthProvider = {
  key: 'whoop',
  implemented: true,
  // WHOOP's documentation asks for an 8-character state. CSRF protection also rests on the state being
  // bound to this browser (sealed cookie) and to the client's connection row, used once, for 10 minutes.
  stateLength: 8,
  pkce: false,
  scopesFor: whoopScopes,
  authorizeUrl(cfg, o) {
    const u = new URL(at(cfg, AUTH))
    u.searchParams.set('response_type', 'code'); u.searchParams.set('client_id', cfg.clientId)
    u.searchParams.set('redirect_uri', cfg.redirectUri); u.searchParams.set('scope', o.scopes.join(' ')); u.searchParams.set('state', o.state)
    return u.toString()
  },
  async exchange(cfg, http, o) {
    return tokens(await callJson(http, at(cfg, TOKEN), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({ grant_type: 'authorization_code', code: o.code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri }) }, { retries: 0 }))
  },
  async refresh(cfg, http, refreshToken) {
    return tokens(await callJson(http, at(cfg, TOKEN), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: 'offline' }) }, { retries: 1 }))
  },
  async revoke(cfg, http, access) {
    await callJson(http, at(cfg, `${API}/v2/user/access`), { method: 'DELETE', headers: { authorization: `Bearer ${access}` } }, { retries: 0 })
  },
  async identity(cfg, http, access) {
    const p = await get<{ user_id: number }>(cfg, http, access, '/v2/user/profile/basic')
    if (p?.user_id === undefined) throw new ProviderError('bad_response')
    return { userId: String(p.user_id), device: DEVICE }
  },
  async fetchWindow(cfg, http, access, w, metrics) {
    const rows: ObsRow[] = []
    let fetched = 0
    const needSleep = wants(metrics, ...SLEEP, ...RECOVERY)
    const sleeps = needSleep ? await collect<WhoopSleep>(cfg, http, access, '/v2/activity/sleep', w) : []
    fetched += sleeps.length
    if (wants(metrics, ...SLEEP)) for (const s of sleeps) rows.push(...sleepRows(s, w.timeZone))
    if (wants(metrics, ...RECOVERY)) {
      const recs = await collect<WhoopRecovery>(cfg, http, access, '/v2/recovery', w)
      fetched += recs.length
      const byId = new Map(sleeps.map((s) => [s.id, s]))
      for (const r of recs) rows.push(...recoveryRows(r, byId.get(r.sleep_id), w.timeZone))
    }
    if (wants(metrics, ...WORKOUT)) {
      const ws = await collect<WhoopWorkout>(cfg, http, access, '/v2/activity/workout', w)
      fetched += ws.length
      for (const x of ws) rows.push(...workoutRows(x, w.timeZone))
    }
    if (wants(metrics, ...CYCLE)) {
      const cs = await collect<WhoopCycle>(cfg, http, access, '/v2/cycle', w)
      fetched += cs.length
      for (const c of cs) rows.push(...cycleRows(c, w.timeZone))
    }
    if (metrics.has('weight')) {
      const b = await get<{ weight_kilogram?: number }>(cfg, http, access, '/v2/user/measurement/body')
      fetched += 1
      rows.push(...bodyRows(b ?? {}, w.to, w.timeZone))
    }
    return { rows: keep(rows, metrics), fetched }
  },
  // v2 events: sleep.*, recovery.* (id = the sleep's UUID), workout.*. Created records arrive as "updated".
  async handleEvent(cfg, http, access, e, tz, metrics): Promise<EventResult> {
    const id = e.objectId ?? ''
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { rows: [], deleted: [] }
    switch (e.type) {
      case 'sleep.deleted': return { rows: [], deleted: [`sleep:${id}`] }
      case 'recovery.deleted': return { rows: [], deleted: [`recovery:${id}`] }
      case 'workout.deleted': return { rows: [], deleted: [`workout:${id}`] }
      case 'workout.updated': return { rows: keep(workoutRows(await get<WhoopWorkout>(cfg, http, access, `/v2/activity/workout/${id}`), tz), metrics), deleted: [] }
      case 'sleep.updated':
      case 'recovery.updated': {
        const s = await get<WhoopSleep>(cfg, http, access, `/v2/activity/sleep/${id}`)
        const rows = sleepRows(s, tz)
        if (!s.nap && wants(metrics, ...RECOVERY)) {
          try { rows.push(...recoveryRows(await get<WhoopRecovery>(cfg, http, access, `/v2/cycle/${s.cycle_id}/recovery`), s, tz)) }
          catch (err) { if (!(err instanceof ProviderError && err.code === 'not_found')) throw err }
        }
        if (wants(metrics, ...CYCLE)) {
          try { rows.push(...cycleRows(await get<WhoopCycle>(cfg, http, access, `/v2/cycle/${s.cycle_id}`), tz)) }
          catch (err) { if (!(err instanceof ProviderError && err.code === 'not_found')) throw err }
        }
        return { rows: keep(rows, metrics), deleted: [] }
      }
      default: return { rows: [], deleted: [] }
    }
  },
}
