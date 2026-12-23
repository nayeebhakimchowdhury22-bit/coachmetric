import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHmac } from 'node:crypto'
import { keyring, open, seal, randomToken, pkceChallenge } from './crypto.ts'
import { localDate, localMinutes, parseOffset, zoneOffset } from './time.ts'
import { METRICS, PROVIDERS, whoopScopes } from './catalogue.ts'
import { sleepRows, recoveryRows, workoutRows, cycleRows, verifyWhoopSignature, whoop, type WhoopSleep, type WhoopRecovery, type WhoopWorkout } from './providers/whoop.ts'
import { activityRows, ouraSleepRows, verifyOuraSignature } from './providers/oura.ts'
import { availability, providerConfig } from './providers/index.ts'
import { callJson } from './http.ts'
import { ProviderError } from './providers/types.ts'
import { resolve, withManual, weekFigures, weekDraft, type Obs } from './analytics.ts'
import { evaluate, defaults, visible, type ClientData } from './alerts.ts'
import { syncConnection, statusAfter, type Deps } from './engine.ts'

const KEY = Buffer.alloc(32, 7).toString('base64')

test('tokens are sealed with AES-GCM: round trip, bound to the connection, tamper and wrong key refused', () => {
  const ring = keyring(KEY)!
  const s = seal(ring, 'secret-access-token', 'conn-1')
  assert.doesNotMatch(s, /secret-access-token/)
  assert.equal(open(ring, s, 'conn-1'), 'secret-access-token')
  assert.equal(open(ring, s, 'conn-2'), null, 'a token copied to another connection does not open')
  const parts = s.split('.'), body = Buffer.from(parts[3]!, 'base64url'); body[0]! ^= 1; parts[3] = body.toString('base64url') // always a real change
  assert.equal(open(ring, parts.join('.'), 'conn-1'), null)
  assert.equal(open(keyring(Buffer.alloc(32, 9).toString('base64'))!, s, 'conn-1'), null)
  // Key rotation: the old key still opens old values while new ones use the new key.
  const rotated = keyring(Buffer.alloc(32, 9).toString('base64'), KEY)!
  assert.equal(open(rotated, s, 'conn-1'), 'secret-access-token')
  assert.notEqual(seal(rotated, 'x').split('.')[0], s.split('.')[0])
  assert.throws(() => keyring('c2hvcnQ='), /32 bytes/)
  assert.equal(randomToken(8).length, 8)
  assert.match(randomToken(64), /^[A-Za-z0-9]{64}$/)
  assert.equal(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM') // RFC 7636 example
})

test('local dates follow the recorded offset, else the client zone across daylight saving', () => {
  assert.equal(parseOffset('-05:00'), -300); assert.equal(parseOffset('Z'), 0); assert.equal(parseOffset('+05:30'), 330); assert.equal(parseOffset('bad'), null)
  // 23:30 UTC on 30 March 2026 is 00:30 BST on 31 March (clocks went forward on 29 March).
  assert.equal(zoneOffset(new Date('2026-03-30T23:30:00Z'), 'Europe/London'), 60)
  assert.equal(localDate('2026-03-30T23:30:00Z', null, 'Europe/London'), '2026-03-31')
  assert.equal(localDate('2026-01-30T23:30:00Z', null, 'Europe/London'), '2026-01-30')
  assert.equal(localDate('2026-12-11T03:00:00Z', -300, 'Europe/London'), '2026-12-10', 'the provider offset wins')
  assert.equal(localMinutes('2026-12-10T23:15:00Z', 0, 'UTC'), 23 * 60 + 15)
})

test('the TypeScript catalogue matches the migration reference rows', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261218000032_wearables.sql', import.meta.url), 'utf8')
  const block = sql.slice(sql.indexOf('insert into public.wearable_metric_types'), sql.indexOf('alter table public.wearable_providers enable'))
  const keys = [...block.matchAll(/\('([a-z_]+)', '/g)].map((m) => m[1]).sort()
  assert.deepEqual(keys, METRICS.map((m) => m.key).sort())
  for (const p of PROVIDERS) assert.match(sql, new RegExp(`\\('${p.key}', `))
  for (const m of METRICS) {
    const line = block.split('\n').find((l) => l.includes(`('${m.key}', `))!
    assert.equal(line.includes(`'${m.unit}'`), true, `${m.key} unit`)
  }
})

const SLEEP: WhoopSleep = {
  id: 'ecfc6a15-4661-442f-a9a4-f160dd7afae8', cycle_id: 93845, user_id: 10129, created_at: '2026-12-11T06:50:00Z', updated_at: '2026-12-11T07:00:00Z',
  start: '2026-12-10T23:30:00Z', end: '2026-12-11T06:45:00Z', timezone_offset: '+00:00', nap: false, score_state: 'SCORED',
  score: { stage_summary: { total_in_bed_time_milli: 26100000, total_awake_time_milli: 1800000, total_no_data_time_milli: 0, total_light_sleep_time_milli: 13200000,
    total_slow_wave_sleep_time_milli: 5400000, total_rem_sleep_time_milli: 5700000 }, respiratory_rate: 15.86, sleep_performance_percentage: 92,
    sleep_consistency_percentage: 81, sleep_efficiency_percentage: 93.1 },
}

test('WHOOP sleep, recovery, workout and cycle records become standard readings with provenance', () => {
  const s = sleepRows(SLEEP, 'Europe/London')
  const by = Object.fromEntries(s.map((r) => [r.metric, r]))
  assert.equal(by.sleep_total!.value, 405) // light + deep + REM = 6 h 45 min
  assert.equal(by.sleep_total!.original_value, 24300000); assert.equal(by.sleep_total!.original_unit, 'ms')
  assert.equal(by.sleep_total!.date, '2026-12-11', 'belongs to the morning it ended')
  assert.deepEqual(by.sleep_total!.details, { bed: 23 * 60 + 30, wake: 6 * 60 + 45 })
  assert.equal(by.sleep_deep!.value, 90); assert.equal(by.sleep_awake!.value, 30); assert.equal(by.sleep_efficiency!.value, 93.1)
  assert.equal(by.respiratory_rate!.value, 15.9)
  assert.ok(s.every((r) => r.record === `sleep:${SLEEP.id}` && r.updated === SLEEP.updated_at))
  // A nap is kept apart; an unscored sleep is "worn, not scored", never a zero.
  assert.deepEqual(sleepRows({ ...SLEEP, nap: true }, 'UTC').map((r) => r.metric), ['sleep_nap'])
  const pending = sleepRows({ ...SLEEP, score_state: 'PENDING_SCORE', score: undefined }, 'UTC')
  assert.deepEqual(pending.map((r) => [r.metric, r.value, r.quality]), [['sleep_total', null, 'pending']])

  const rec: WhoopRecovery = { cycle_id: 93845, sleep_id: SLEEP.id, user_id: 10129, created_at: '2026-12-11T07:01:00Z', updated_at: '2026-12-11T07:02:00Z', score_state: 'SCORED',
    score: { user_calibrating: true, recovery_score: 44, resting_heart_rate: 64, hrv_rmssd_milli: 31.813562 } }
  const r = recoveryRows(rec, SLEEP, 'UTC')
  assert.deepEqual(r.map((x) => [x.metric, x.value, x.quality]), [['recovery_score', 44, 'calibrating'], ['resting_hr', 64, 'calibrating'], ['hrv_rmssd', 31.8, 'calibrating']])
  assert.equal(r[0]!.date, '2026-12-11'); assert.equal(r[0]!.record, `recovery:${SLEEP.id}`)

  const w: WhoopWorkout = { id: '1043b6fa-46d9-4e2a-9d58-0e1f5c3c35d6', user_id: 10129, created_at: '', updated_at: '2026-12-11T19:00:00Z', start: '2026-12-11T17:00:00Z',
    end: '2026-12-11T18:02:00Z', timezone_offset: '-05:00', sport_name: 'weightlifting', score_state: 'SCORED',
    score: { strain: 8.2463, average_heart_rate: 123, max_heart_rate: 146, kilojoule: 1569.34, zone_durations: { zone_zero_milli: 300000, zone_one_milli: 600000,
      zone_two_milli: 900000, zone_three_milli: 900000, zone_four_milli: 600000, zone_five_milli: 0 } } }
  const wr = Object.fromEntries(workoutRows(w, 'UTC').map((x) => [x.metric, x]))
  assert.equal(wr.workout_duration!.value, 62); assert.equal(wr.workout_energy!.value, 375); assert.equal(wr.workout_energy!.original_unit, 'kJ')
  assert.deepEqual(wr.workout_duration!.details, { sport: 'weightlifting', zones: [5, 10, 15, 15, 10, 0] })
  assert.equal(wr.training_strain!.value, 8.2); assert.equal(wr.workout_duration!.date, '2026-12-11')
  const cycle = { id: 93845, user_id: 1, created_at: '', updated_at: 'x', start: '2026-12-11T06:45:00Z', end: '2026-12-12T06:30:00Z', timezone_offset: '+00:00', score_state: 'SCORED' as const,
    score: { strain: 12.04, kilojoule: 9000, average_heart_rate: 70, max_heart_rate: 160 } }
  const cy = cycleRows(cycle, 'UTC')
  assert.deepEqual(cy.map((x) => [x.metric, x.value]), [['day_strain', 12], ['total_energy', 2151]])
  assert.deepEqual(cycleRows({ ...cycle, end: null, score: { ...cycle.score, kilojoule: 0 } }, 'UTC'), [], 'an open cycle is partial and skipped')
})

test('WHOOP webhooks: signature over timestamp and raw body, old timestamps refused', () => {
  const body = JSON.stringify({ user_id: 10129, id: SLEEP.id, type: 'sleep.updated', trace_id: 't-1' })
  const now = 1_766_000_000_000
  const ts = String(now - 1000)
  const sig = createHmac('sha256', 'client-secret').update(ts + body).digest('base64')
  assert.equal(verifyWhoopSignature({ secret: 'client-secret', signature: sig, timestamp: ts, body, now }), true)
  assert.equal(verifyWhoopSignature({ secret: 'client-secret', signature: sig, timestamp: ts, body: body + ' ', now }), false)
  assert.equal(verifyWhoopSignature({ secret: 'other', signature: sig, timestamp: ts, body, now }), false)
  assert.equal(verifyWhoopSignature({ secret: 'client-secret', signature: sig, timestamp: ts, body, now: now + 10 * 60_000 }), false, 'replayed later')
  assert.equal(verifyWhoopSignature({ secret: 'client-secret', signature: null, timestamp: ts, body, now }), false)
  const o = createHmac('sha256', 's').update('123' + '{}').digest('hex').toUpperCase()
  assert.equal(verifyOuraSignature({ secret: 's', signature: o, timestamp: '123', body: '{}' }), true)
})

test('only the scopes the chosen measurements need are requested', () => {
  assert.deepEqual(whoopScopes(['sleep_total']).sort(), ['offline', 'read:profile', 'read:sleep'])
  assert.deepEqual(whoopScopes(['recovery_score']).sort(), ['offline', 'read:profile', 'read:recovery', 'read:sleep'])
  assert.ok(whoopScopes(['weight']).includes('read:body_measurement'))
  assert.ok(!whoopScopes(['weight']).includes('read:workout'))
  const u = new URL(whoop.authorizeUrl({ clientId: 'cid', clientSecret: 's', redirectUri: 'https://x.example/api/wearables/whoop/callback' }, { state: 'abcdefgh', scopes: ['offline', 'read:sleep'] }))
  assert.equal(u.origin + u.pathname, 'https://api.prod.whoop.com/oauth/oauth2/auth')
  assert.equal(u.searchParams.get('scope'), 'offline read:sleep'); assert.equal(u.searchParams.get('state'), 'abcdefgh')
})

test('availability is honest: built and configured, not configured, coming soon, or needs the phone app', () => {
  const env = { APP_ORIGIN: 'https://app.example', APP_ENV: 'staging', WEARABLE_TOKEN_KEY: KEY, WHOOP_CLIENT_ID: 'a', WHOOP_CLIENT_SECRET: 'b', OURA_CLIENT_ID: 'a', OURA_CLIENT_SECRET: 'b' }
  assert.equal(availability('whoop', env), 'available')
  assert.equal(availability('whoop', { ...env, WHOOP_CLIENT_SECRET: undefined }), 'not_configured')
  assert.equal(availability('whoop', { ...env, WEARABLE_TOKEN_KEY: undefined }), 'not_configured')
  assert.equal(availability('oura', env), 'coming_soon', 'written but not tested with a real account')
  assert.equal(availability('garmin', env), 'coming_soon')
  assert.equal(availability('apple_health', env), 'native_app')
  assert.equal(providerConfig('whoop', { ...env, WEARABLE_PROVIDER_BASE: 'http://127.0.0.1:9' })!.base, undefined, 'stub base only locally')
  assert.equal(providerConfig('whoop', env)!.redirectUri, 'https://app.example/api/wearables/whoop/callback')
  const pasted = providerConfig('whoop', { ...env, WHOOP_CLIENT_ID: ' cid-from-portal\n', WHOOP_CLIENT_SECRET: '\tsecret ' })!
  assert.deepEqual([pasted.clientId, pasted.clientSecret], ['cid-from-portal', 'secret'], 'pasted whitespace is trimmed')
})

test('Oura daily activity and sleep map to the same standard readings', () => {
  const a = activityRows({ id: 'a', day: '2026-12-10', timestamp: '2026-12-10T04:00:00+00:00', steps: 0, active_calories: 210, total_calories: 2300, high_activity_time: 600, medium_activity_time: 1200 }, 'UTC')
  assert.deepEqual(a.map((x) => [x.metric, x.value]), [['steps', 0], ['active_energy', 210], ['total_energy', 2300], ['active_minutes', 30]])
  const s = ouraSleepRows({ id: 's', day: '2026-12-11', type: 'long_sleep', bedtime_start: '2026-12-10T23:00:00+00:00', bedtime_end: '2026-12-11T07:00:00+00:00',
    total_sleep_duration: 25200, efficiency: 88, average_hrv: 41, lowest_heart_rate: 52 }, 'UTC')
  assert.deepEqual(s.map((x) => [x.metric, x.value]), [['sleep_total', 420], ['sleep_efficiency', 88], ['hrv_rmssd', 41], ['resting_hr', 52]])
})

test('provider calls retry 429 and 5xx with backoff, then map errors to safe codes', async () => {
  const waits: number[] = []
  let n = 0
  const http = (async () => { n++; return n < 3 ? new Response('busy', { status: n === 1 ? 429 : 503, headers: n === 1 ? { 'retry-after': '2' } : {} }) : Response.json({ ok: 1 }) }) as typeof fetch
  assert.deepEqual(await callJson(http, 'https://x.example', {}, { sleep: async (ms) => { waits.push(ms) } }), { ok: 1 })
  assert.deepEqual(waits, [2000, 1000])
  const deny = (async () => new Response('no', { status: 401 })) as typeof fetch
  await assert.rejects(callJson(deny, 'https://x.example', {}), (e: unknown) => e instanceof ProviderError && e.code === 'unauthorised')
  assert.deepEqual(statusAfter(new ProviderError('invalid_grant')), { status: 'reconnect_required', code: 'invalid_grant' })
  assert.deepEqual(statusAfter(new ProviderError('forbidden', 403)), { status: 'permission_required', code: 'forbidden' })
  assert.deepEqual(statusAfter(new ProviderError('server', 502)), { status: 'sync_failed', code: 'http_502' })
})

const o = (client: string, date: string, metric: Obs['metric'], provider: Obs['provider'], value: number | null, extra: Partial<Obs> = {}): Obs =>
  ({ client, date, metric, provider, value, quality: value === null ? 'pending' : 'valid', id: `${provider}-${metric}-${date}-${extra.at ?? ''}`, at: `${date}T07:00:00Z`, end: null, details: null, demo: false, ...extra })

test('one value per day: priority and preference choose, steps are never added, missing is not zero', () => {
  const obs = [
    o('c', '2026-12-01', 'steps', 'apple_health', 9000), o('c', '2026-12-01', 'steps', 'garmin', 8800),
    o('c', '2026-12-02', 'steps', 'apple_health', 0),
    o('c', '2026-12-01', 'sleep_total', 'whoop', 400), o('c', '2026-12-01', 'sleep_total', 'apple_health', 410),
    o('c', '2026-12-01', 'sleep_total', 'whoop', 30, { at: '2026-12-01T13:00:00Z' }), // a second, shorter session
  ]
  let r = resolve(obs)
  const day = (m: Obs['metric'], d: string) => r.get('c')!.get(m)!.get(d)
  assert.deepEqual([day('steps', '2026-12-01')!.value, day('steps', '2026-12-01')!.provider], [8800, 'garmin'])
  assert.deepEqual(day('steps', '2026-12-01')!.others, [{ provider: 'apple_health', value: 9000 }])
  assert.equal(day('steps', '2026-12-02')!.value, 0, 'a genuine zero')
  assert.equal(day('steps', '2026-12-03'), undefined, 'no reading is no value')
  assert.deepEqual([day('sleep_total', '2026-12-01')!.value, day('sleep_total', '2026-12-01')!.provider], [400, 'whoop'], 'the longest WHOOP sleep, WHOOP above Apple for sleep')
  r = resolve(obs, new Map([['c', { steps: 'apple_health', sleep_total: 'apple_health' }]]))
  assert.equal(day('steps', '2026-12-01')!.value, 9000)
  assert.equal(day('sleep_total', '2026-12-01')!.value, 410)
  // Manual entries fill only days with no device value.
  const steps = withManual(r, 'c', 'steps', new Map([['2026-12-01', 1], ['2026-12-05', 5000]]))
  assert.equal(steps.get('2026-12-01')!.value, 9000); assert.deepEqual([steps.get('2026-12-05')!.value, steps.get('2026-12-05')!.provider], [5000, 'manual'])
})

test('provider scores and HRV stay with a single provider for the whole series', () => {
  const obs = [
    ...['01', '02', '03'].map((d) => o('c', `2026-12-${d}`, 'hrv_rmssd', 'whoop', 60)),
    ...['02', '03', '04'].map((d) => o('c', `2026-12-${d}`, 'hrv_rmssd', 'oura', 30)),
    o('c', '2026-12-05', 'hrv_rmssd', 'oura', 31), o('c', '2026-12-06', 'recovery_score', 'whoop', null),
  ]
  const r = resolve(obs)
  const h = r.get('c')!.get('hrv_rmssd')!
  assert.deepEqual([...h.values()].map((d) => d.provider), ['oura', 'oura', 'oura', 'oura'], 'the provider with most days, never a mix')
  assert.equal(h.get('2026-12-01'), undefined)
  assert.equal(r.get('c')!.get('recovery_score')!.get('2026-12-06')!.quality, 'unscored')
})

test('weekly figures compare with the week before and flag incomplete data; the draft states facts only', () => {
  const obs: Obs[] = []
  for (let i = 0; i < 14; i++) {
    const d = `2026-12-${String(i + 1).padStart(2, '0')}`
    if (i !== 9 && i !== 10 && i !== 11) obs.push(o('c', d, 'steps', 'garmin', i < 7 ? 6000 : 9000))
    obs.push(o('c', d, 'sleep_total', 'whoop', i < 7 ? 420 : 390))
    obs.push(o('c', d, 'recovery_score', 'whoop', i < 7 ? 70 : 60))
  }
  const f = weekFigures({ r: resolve(obs), client: 'c', weekStart: '2026-12-08', stepTarget: 8000 })
  const by = Object.fromEntries(f.map((x) => [x.key, x]))
  assert.deepEqual([by.steps!.now, by.steps!.prev, by.steps!.pct, by.steps!.have], [9000, 6000, 50, 4])
  assert.equal(by.step_adherence!.now, 100)
  assert.deepEqual([by.sleep!.now, by.sleep!.prev, by.sleep!.trend], [6.5, 7, 'down'])
  assert.equal(by.recovery_score!.pct, null, 'no percentage on a proprietary score')
  const text = weekDraft('Ada Lovelace', f)
  assert.match(text, /^Hi Ada/); assert.match(text, /Not every day was recorded \(daily steps 4\/7\)/)
  assert.doesNotMatch(text, /because|caused|diagnos/i)
})

const series = (vals: [string, number | null][]) => new Map(vals.map(([d, v]) => [d, { value: v, provider: 'whoop' as const, id: null, quality: 'valid' as const, others: [] }]))
const range = (from: string, n: number, f: (i: number) => number | null): [string, number | null][] =>
  Array.from({ length: n }, (_, i) => { const d = new Date(from + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return [d.toISOString().slice(0, 10), f(i)] })

test('alerts need a baseline and enough recent data, and one issue keeps one fingerprint', () => {
  const base: ClientData = { client: 'c', name: 'Ada', today: '2026-12-20', stepTarget: 8000, connections: [], anyReading: '2026-12-20' }
  // Sleep: 28 baseline days at 7 h 30, last 7 days at 6 h 15 (17% lower).
  const sleep = series(range('2026-11-16', 35, (i) => (i < 28 ? 450 : 375)))
  let a = evaluate({ ...base, sleep }, defaults())
  assert.deepEqual(a.map((x) => x.rule), ['sleep_decline'])
  assert.match(a[0]!.reason, /6 h 15 min, against 7 h 30 min/)
  const fp = a[0]!.fingerprint
  // A day later the same episode keeps the same fingerprint.
  const later = evaluate({ ...base, today: '2026-12-21', sleep: series([...range('2026-11-16', 36, (i) => (i < 28 ? 450 : 375))]) }, defaults())
  assert.equal(later[0]!.fingerprint, fp)
  // Too little baseline: no alert.
  assert.equal(evaluate({ ...base, sleep: series(range('2026-12-04', 17, (i) => (i < 10 ? 450 : 375))) }, defaults()).length, 0)
  // Missed steps: three recorded days below target; a missing day is not a miss.
  const steps = series([['2026-12-16', 9000], ['2026-12-17', 4000], ['2026-12-18', 5000], ['2026-12-19', 3000]])
  a = evaluate({ ...base, steps }, defaults())
  assert.deepEqual(a.map((x) => [x.rule, x.fingerprint]), [['missed_steps', 'missed_steps:2026-12-17']])
  assert.equal(evaluate({ ...base, steps: series([['2026-12-17', 4000], ['2026-12-19', 3000]]) }, defaults()).length, 0)
  // Disabled rules stay quiet; reviewed alerts are hidden, snoozed until their date.
  assert.equal(evaluate({ ...base, steps }, defaults().map((s) => ({ ...s, enabled: false }))).length, 0)
  const al = evaluate({ ...base, steps }, defaults())
  assert.equal(visible(al, [{ client_id: 'c', fingerprint: 'missed_steps:2026-12-17', status: 'reviewed', snoozed_until: null }], '2026-12-20').length, 0)
  assert.equal(visible(al, [{ client_id: 'c', fingerprint: 'missed_steps:2026-12-17', status: 'snoozed', snoozed_until: '2026-12-22' }], '2026-12-20').length, 0)
  assert.equal(visible(al, [{ client_id: 'c', fingerprint: 'missed_steps:2026-12-17', status: 'snoozed', snoozed_until: '2026-12-22' }], '2026-12-22').length, 1)
  // Connections: reconnect needed; missing data.
  a = evaluate({ ...base, anyReading: '2026-12-15', connections: [{ provider: 'whoop', label: 'WHOOP', status: 'reconnect_required', lastSuccess: '2026-12-15T08:00:00Z', demo: false }] }, defaults())
  assert.deepEqual(a.map((x) => x.rule).sort(), ['missing_data', 'sync_failed'])
  for (const x of a) assert.doesNotMatch(x.suggestion + x.reason, /diagnos|disease|illness detected/i)
})

test('sync engine: refreshes an expiring token, writes readings, records the run; a refused refresh asks to reconnect', async () => {
  const ring = keyring(KEY)!
  const calls: [string, Record<string, unknown>][] = []
  const conn = { id: 'c1', workspace_id: 'w', client_id: 'cl', provider: 'whoop', status: 'active', provider_user_id: '1', device_name: 'WHOOP', time_zone: 'UTC',
    is_demo: false, last_success_at: null, backfilled_at: null, failure_count: 0, access_enc: seal(ring, 'old-access', 'c1'), refresh_enc: seal(ring, 'refresh-1', 'c1'),
    expires_at: new Date(Date.now() + 30_000).toISOString(), key_id: ring.current, lease_until: null, metrics: ['sleep_total', 'hrv_rmssd'] }
  const rpc: Deps['rpc'] = async (fn, args) => {
    calls.push([fn, args])
    if (fn === 'job_wearable_connection') return { data: [conn], error: null }
    if (fn === 'job_wearable_lease') return { data: true, error: null }
    if (fn === 'job_wearable_begin_run') return { data: 7, error: null }
    if (fn === 'job_wearable_upsert') return { data: [{ written: (args.rows as unknown[]).length, unchanged: 0, refused: 0 }], error: null }
    return { data: null, error: null }
  }
  let refreshBody = ''
  const http = (async (url: string, init?: RequestInit) => {
    const u = String(url)
    if (u.endsWith('/oauth/oauth2/token')) { refreshBody = String(init?.body); return Response.json({ access_token: 'new-access', refresh_token: 'refresh-2', expires_in: 3600, scope: 'offline read:sleep' }) }
    assert.equal((init?.headers as Record<string, string>).authorization, 'Bearer new-access')
    if (u.includes('/v2/activity/sleep')) return Response.json({ records: [SLEEP], next_token: null })
    if (u.includes('/v2/recovery')) return Response.json({ records: [], next_token: null })
    return new Response('?', { status: 404 })
  }) as typeof fetch
  const env = { APP_ORIGIN: 'https://app.example', WEARABLE_TOKEN_KEY: KEY, WHOOP_CLIENT_ID: 'cid', WHOOP_CLIENT_SECRET: 'cs' }
  const r = await syncConnection({ rpc, token: 't'.repeat(40), ring, env, http }, 'c1', 'manual')
  assert.equal(r.outcome, 'ok')
  assert.match(refreshBody, /grant_type=refresh_token/); assert.match(refreshBody, /refresh_token=refresh-1/)
  const saved = calls.find(([f]) => f === 'job_wearable_save_credentials')![1]
  assert.equal(open(ring, String(saved.p_refresh), 'c1'), 'refresh-2', 'the rotated refresh token is stored, encrypted')
  assert.doesNotMatch(JSON.stringify(calls), /new-access|refresh-2/)
  const rows = calls.find(([f]) => f === 'job_wearable_upsert')![1].rows as { metric: string }[]
  assert.deepEqual(rows.map((x) => x.metric), ['sleep_total'], 'only imported measurements are sent')
  assert.deepEqual(calls.find(([f]) => f === 'job_wearable_begin_run')![1].p_trigger, 'initial')

  // The provider refuses the refresh token: the connection asks the client to reconnect, nothing else breaks.
  calls.length = 0
  const refused = (async (url: string) => (String(url).endsWith('/token') ? new Response('{"error":"invalid_grant"}', { status: 400 }) : Response.json({ records: [] }))) as typeof fetch
  const r2 = await syncConnection({ rpc, token: 't'.repeat(40), ring, env, http: refused }, 'c1', 'scheduled')
  assert.equal(r2.outcome, 'failed')
  assert.deepEqual(calls.find(([f]) => f === 'job_wearable_set_status')![1], { token: 't'.repeat(40), connection: 'c1', p_status: 'reconnect_required', p_error: 'invalid_grant', ok: false, backfilled: false })
  assert.ok(calls.some(([f]) => f === 'job_wearable_lease' && calls.find(([g, a]) => g === f && a.seconds === 0)), 'the lease is released')
})
