// Oura API v2 (cloud.ouraring.com/v2/docs). Written against the published documentation and unit-tested
// with documented response shapes, but NOT yet tested with a real Oura account, so `implemented` is false
// and the app shows Oura as "Coming soon". To switch it on: register an Oura API application, set
// OURA_CLIENT_ID / OURA_CLIENT_SECRET, connect a test ring, then flip `implemented` after checking the data.
//
// OAuth: https://cloud.ouraring.com/oauth/authorize -> https://api.ouraring.com/oauth/token
// Data:  GET https://api.ouraring.com/v2/usercollection/{daily_activity|daily_readiness|sleep|workout}?start_date&end_date&next_token
// Webhooks: x-oura-signature = HEX(HMAC-SHA256(client secret, x-oura-timestamp + body)), subscriptions renewed by the app.
import { createHmac } from 'node:crypto'
import type { MetricKey } from '../catalogue.ts'
import { callJson, form } from '../http.ts'
import { localDate, localMinutes } from '../time.ts'
import { safeEqual } from '../crypto.ts'
import { ProviderError, type Http, type ObsRow, type OAuthProvider, type ProviderConfig, type Tokens, type Window } from './types.ts'

const AUTH = 'https://cloud.ouraring.com/oauth/authorize'
const TOKEN = 'https://api.ouraring.com/oauth/token'
const API = 'https://api.ouraring.com/v2/usercollection'
const DEVICE = 'Oura Ring'

export type OuraActivity = { id: string; day: string; timestamp: string; steps?: number; active_calories?: number; total_calories?: number
  equivalent_walking_distance?: number; high_activity_time?: number; medium_activity_time?: number }
export type OuraReadiness = { id: string; day: string; timestamp: string; score: number | null }
export type OuraSleep = { id: string; day: string; type: string; bedtime_start: string; bedtime_end: string; total_sleep_duration?: number | null
  efficiency?: number | null; rem_sleep_duration?: number | null; deep_sleep_duration?: number | null; light_sleep_duration?: number | null
  awake_time?: number | null; average_hrv?: number | null; lowest_heart_rate?: number | null; average_breath?: number | null }

const offsetOf = (iso: string) => { const m = /([+-]\d{2}):?(\d{2})$/.exec(iso); return m ? (m[1]!.startsWith('-') ? -1 : 1) * (Math.abs(Number(m[1])) * 60 + Number(m[2])) : null }

export function activityRows(a: OuraActivity, tz: string): ObsRow[] {
  const base = { at: a.timestamp, end: null, offset: offsetOf(a.timestamp), tz, date: a.day, record: `activity:${a.day}`, updated: null, quality: 'valid' as const, device: DEVICE }
  const out: ObsRow[] = []
  const put = (metric: MetricKey, v: number | undefined, unit: string, conv = (x: number) => x) => { if (typeof v === 'number') out.push({ ...base, metric, value: conv(v), original_value: v, original_unit: unit }) }
  put('steps', a.steps, 'steps'); put('active_energy', a.active_calories, 'kcal'); put('total_energy', a.total_calories, 'kcal')
  put('walking_distance', a.equivalent_walking_distance, 'm')
  if (typeof a.high_activity_time === 'number' || typeof a.medium_activity_time === 'number') {
    const s = (a.high_activity_time ?? 0) + (a.medium_activity_time ?? 0)
    out.push({ ...base, metric: 'active_minutes', value: Math.round(s / 60), original_value: s, original_unit: 's' })
  }
  return out
}
export function readinessRows(r: OuraReadiness, tz: string): ObsRow[] {
  return [{ metric: 'readiness_score', value: r.score, original_value: r.score, original_unit: 'score', at: r.timestamp, offset: offsetOf(r.timestamp), tz, date: r.day,
    record: `readiness:${r.day}`, updated: null, quality: r.score === null ? 'pending' : 'valid', device: DEVICE }]
}
export function ouraSleepRows(s: OuraSleep, tz: string): ObsRow[] {
  const off = offsetOf(s.bedtime_end)
  const base = { at: s.bedtime_start, end: s.bedtime_end, offset: off, tz, date: localDate(s.bedtime_end, off, tz), record: `sleep:${s.id}`, updated: null, quality: 'valid' as const, device: DEVICE }
  if (s.type !== 'long_sleep') {
    return typeof s.total_sleep_duration === 'number' ? [{ ...base, metric: 'sleep_nap', value: Math.round(s.total_sleep_duration / 60), original_value: s.total_sleep_duration, original_unit: 's' }] : []
  }
  const out: ObsRow[] = []
  const put = (metric: MetricKey, v: number | null | undefined, unit: string, conv = (x: number) => x, details: ObsRow['details'] = null) => {
    if (typeof v === 'number') out.push({ ...base, metric, value: conv(v), original_value: v, original_unit: unit, details })
  }
  const mins = (x: number) => Math.round(x / 6) / 10
  put('sleep_total', s.total_sleep_duration, 's', mins, { bed: localMinutes(s.bedtime_start, off, tz), wake: localMinutes(s.bedtime_end, off, tz) })
  put('sleep_efficiency', s.efficiency, '%'); put('sleep_rem', s.rem_sleep_duration, 's', mins); put('sleep_deep', s.deep_sleep_duration, 's', mins)
  put('sleep_light', s.light_sleep_duration, 's', mins); put('sleep_awake', s.awake_time, 's', mins)
  put('hrv_rmssd', s.average_hrv, 'ms'); put('resting_hr', s.lowest_heart_rate, 'bpm'); put('respiratory_rate', s.average_breath, 'breaths/min')
  return out
}

export function verifyOuraSignature(o: { secret: string; signature: string | null; timestamp: string | null; body: string }): boolean {
  if (!o.signature || !o.timestamp) return false
  const expected = createHmac('sha256', o.secret).update(o.timestamp + o.body).digest('hex').toUpperCase()
  return safeEqual(expected, o.signature.toUpperCase())
}

function tokens(r: { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string }): Tokens {
  if (!r?.access_token) throw new ProviderError('bad_response')
  return { access: r.access_token, refresh: r.refresh_token ?? null, expiresAt: typeof r.expires_in === 'number' ? new Date(Date.now() + r.expires_in * 1000).toISOString() : null,
    scopes: r.scope ? r.scope.split(' ') : null }
}
async function collect<T>(cfg: ProviderConfig, http: Http, access: string, kind: string, w: Window): Promise<T[]> {
  const out: T[] = []
  let next: string | null = null
  for (let p = 0; p < 20; p++) {
    const u = new URL(`${cfg.base ?? ''}${cfg.base ? '/v2/usercollection' : API}/${kind}`)
    u.searchParams.set('start_date', w.from.toISOString().slice(0, 10)); u.searchParams.set('end_date', w.to.toISOString().slice(0, 10))
    if (next) u.searchParams.set('next_token', next)
    const page: { data: T[]; next_token?: string | null } = await callJson(http, u.toString(), { headers: { authorization: `Bearer ${access}` } })
    out.push(...(page.data ?? [])); next = page.next_token ?? null
    if (!next) break
  }
  return out
}

export const oura: OAuthProvider = {
  key: 'oura',
  implemented: false,
  stateLength: 32,
  pkce: false,
  scopesFor(metrics) {
    const s = new Set<string>(['personal'])
    for (const k of metrics) {
      if (['steps', 'active_energy', 'total_energy', 'walking_distance', 'active_minutes', 'readiness_score', 'hrv_rmssd', 'resting_hr', 'respiratory_rate'].includes(k) || k.startsWith('sleep_')) s.add('daily')
      if (k.startsWith('workout_')) s.add('workout')
    }
    return [...s]
  },
  authorizeUrl(cfg, o) {
    const u = new URL(AUTH)
    u.searchParams.set('response_type', 'code'); u.searchParams.set('client_id', cfg.clientId); u.searchParams.set('redirect_uri', cfg.redirectUri)
    u.searchParams.set('scope', o.scopes.join(' ')); u.searchParams.set('state', o.state)
    return u.toString()
  },
  async exchange(cfg, http, o) {
    return tokens(await callJson(http, TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({ grant_type: 'authorization_code', code: o.code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri }) }, { retries: 0 }))
  },
  async refresh(cfg, http, refreshToken) {
    return tokens(await callJson(http, TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: cfg.clientId, client_secret: cfg.clientSecret }) }, { retries: 1 }))
  },
  async revoke() { /* Oura documents no revoke endpoint for API apps; the client removes access in the Oura app. */ },
  async identity(cfg, http, access) {
    const p = await callJson<{ id?: string }>(http, `${cfg.base ? cfg.base + '/v2/usercollection' : API}/personal_info`, { headers: { authorization: `Bearer ${access}` } })
    if (!p?.id) throw new ProviderError('bad_response')
    return { userId: p.id, device: DEVICE }
  },
  async fetchWindow(cfg, http, access, w, metrics) {
    const rows: ObsRow[] = []
    let fetched = 0
    if (['steps', 'active_energy', 'total_energy', 'walking_distance', 'active_minutes'].some((k) => metrics.has(k as MetricKey))) {
      const a = await collect<OuraActivity>(cfg, http, access, 'daily_activity', w); fetched += a.length; for (const x of a) rows.push(...activityRows(x, w.timeZone))
    }
    if (metrics.has('readiness_score')) {
      const r = await collect<OuraReadiness>(cfg, http, access, 'daily_readiness', w); fetched += r.length; for (const x of r) rows.push(...readinessRows(x, w.timeZone))
    }
    if ([...metrics].some((k) => k.startsWith('sleep_') || ['hrv_rmssd', 'resting_hr', 'respiratory_rate'].includes(k))) {
      const s = await collect<OuraSleep>(cfg, http, access, 'sleep', w); fetched += s.length; for (const x of s) rows.push(...ouraSleepRows(x, w.timeZone))
    }
    return { rows: rows.filter((r) => metrics.has(r.metric)), fetched }
  },
}
