// Turning stored readings into one value per client, day and measurement, then weekly figures.
// Deterministic and pure, so the same numbers appear on every screen and in tests.
//
// Rules:
//   * one provider's value per day; values from different providers are never added together
//   * which provider: the client's preferred source for that measurement when it has a value that day,
//     otherwise the default priority (catalogue.defaultPriority)
//   * provider scores (recovery, readiness, strain) and HRV are never mixed across providers in one series:
//     a series uses a single provider for the whole period (preferred, else the one with most days)
//   * within one provider: the main sleep of the night (longest), naps and workouts summed for the day
//   * no reading = missing (null), never zero; a genuine zero (0 steps) stays zero
//   * pending/unscorable readings count as "worn but not scored", not as values
import { METRIC, defaultPriority, isMetric, isProvider, type MetricKey, type ProviderKey } from './catalogue.ts'
import { addDaysIso, daysBetween } from './time.ts'

export type Obs = {
  client: string; date: string; metric: MetricKey; provider: ProviderKey; value: number | null; quality: string
  id: string; at: string; end: string | null; details: Record<string, unknown> | null; demo: boolean
}
export type Day = { value: number | null; provider: ProviderKey | 'manual' | null; id: string | null; quality: 'valid' | 'calibrating' | 'unscored' | 'missing'; others: { provider: ProviderKey; value: number }[] }
export type Prefs = Partial<Record<MetricKey, ProviderKey | null>>

export function parseSeries(json: unknown): Obs[] {
  if (!Array.isArray(json)) return []
  const out: Obs[] = []
  for (const r of json) {
    if (!Array.isArray(r) || !isMetric(r[2]) || !isProvider(r[3])) continue
    out.push({ client: String(r[0]), date: String(r[1]), metric: r[2], provider: r[3], value: r[4] === null ? null : Number(r[4]), quality: String(r[5]),
      id: String(r[6]), at: String(r[7]), end: r[8] ? String(r[8]) : null, details: (r[9] as Record<string, unknown>) ?? null, demo: !!r[10] })
  }
  return out
}

const usable = (o: Obs) => o.value !== null && (o.quality === 'valid' || o.quality === 'calibrating')
const SUM: MetricKey[] = ['sleep_nap', 'workout_duration', 'workout_energy']
const MAX: MetricKey[] = ['workout_max_hr', 'training_strain']
const MEAN: MetricKey[] = ['workout_avg_hr']

// One provider's value for one day.
function providerDay(list: Obs[], metric: MetricKey, sleepPick: Map<string, string>): Obs | { value: number; id: string; quality: string; provider: ProviderKey } | null {
  const ok = list.filter(usable)
  if (!ok.length) return null
  const p = ok[0]!.provider
  if (SUM.includes(metric) || MAX.includes(metric) || MEAN.includes(metric)) {
    const vs = ok.map((o) => o.value!)
    const v = SUM.includes(metric) ? vs.reduce((a, b) => a + b, 0) : MAX.includes(metric) ? Math.max(...vs) : vs.reduce((a, b) => a + b, 0) / vs.length
    return { value: Math.round(v * 10) / 10, id: ok[0]!.id, quality: ok.some((o) => o.quality === 'calibrating') ? 'calibrating' : 'valid', provider: p }
  }
  if (METRIC[metric].category === 'sleep') {
    // Stage figures come from the same night as the chosen total sleep.
    const at = sleepPick.get(`${p}|${ok[0]!.client}|${ok[0]!.date}`)
    const same = at ? ok.find((o) => o.at === at) : undefined
    if (same) return same
  }
  return ok.reduce((a, b) => (b.at > a.at ? b : a))
}

export type Resolved = Map<string, Map<MetricKey, Map<string, Day>>> // client -> metric -> date -> day
export const dayOf = (r: Resolved, client: string, metric: MetricKey, date: string): Day | undefined => r.get(client)?.get(metric)?.get(date)

export function resolve(obs: Obs[], prefsByClient: Map<string, Prefs> = new Map()): Resolved {
  // Group: client|metric -> date -> provider -> readings
  const g = new Map<string, Map<string, Map<ProviderKey, Obs[]>>>()
  const sleepPick = new Map<string, string>() // provider|client|date -> measured_at of the longest main sleep
  const longest = new Map<string, number>()
  for (const o of obs) {
    const k = `${o.client}|${o.metric}`
    let byDate = g.get(k); if (!byDate) g.set(k, (byDate = new Map()))
    let byP = byDate.get(o.date); if (!byP) byDate.set(o.date, (byP = new Map()))
    let l = byP.get(o.provider); if (!l) byP.set(o.provider, (l = []))
    l.push(o)
    if (o.metric === 'sleep_total' && usable(o)) {
      const sk = `${o.provider}|${o.client}|${o.date}`
      if ((longest.get(sk) ?? -1) < o.value!) { longest.set(sk, o.value!); sleepPick.set(sk, o.at) }
    }
  }
  const out: Resolved = new Map()
  for (const [k, byDate] of g) {
    const [client, metric] = k.split('|') as [string, MetricKey]
    const pref = prefsByClient.get(client)?.[metric] ?? null
    const prio = [...(pref ? [pref] : []), ...defaultPriority(metric).filter((p) => p !== pref)]
    const t = METRIC[metric]
    // Non-comparable measures: one provider for the whole series.
    let only: ProviderKey | null = null
    if (t.proprietary || !t.comparable) {
      const count = new Map<ProviderKey, number>()
      for (const byP of byDate.values()) for (const [p, l] of byP) if (l.some(usable)) count.set(p, (count.get(p) ?? 0) + 1)
      only = pref && count.has(pref) ? pref : [...count.entries()].sort((a, b) => b[1] - a[1] || prio.indexOf(a[0]) - prio.indexOf(b[0]))[0]?.[0] ?? null
    }
    const days = new Map<string, Day>()
    for (const [date, byP] of byDate) {
      const cands = [...byP.entries()]
        .map(([p, l]) => ({ p, v: providerDay(l, metric, sleepPick), unscored: l.some((o) => o.quality === 'pending' || o.quality === 'unscorable') }))
      const chosen = cands.filter((c) => c.v && (!only || c.p === only)).sort((a, b) => prio.indexOf(a.p) - prio.indexOf(b.p))[0]
      const others = cands.filter((c) => c.v && c !== chosen).map((c) => ({ provider: c.p, value: c.v!.value! }))
      if (chosen?.v) days.set(date, { value: chosen.v.value, provider: chosen.p, id: chosen.v.id, quality: chosen.v.quality === 'calibrating' ? 'calibrating' : 'valid', others })
      else if (cands.some((c) => c.unscored && (!only || c.p === only))) days.set(date, { value: null, provider: null, id: null, quality: 'unscored', others })
    }
    let m = out.get(client); if (!m) out.set(client, (m = new Map()))
    m.set(metric, days)
  }
  return out
}

// Manual check-in entries fill days no device covered (steps, sleep in hours, weight).
export function withManual(r: Resolved, client: string, metric: MetricKey, manual: Map<string, number>, factor = 1): Map<string, Day> {
  const days = new Map(r.get(client)?.get(metric) ?? [])
  for (const [date, v] of manual) {
    const d = days.get(date)
    if (!d || d.value === null) days.set(date, { value: Math.round((v / factor) * 10) / 10, provider: 'manual', id: null, quality: 'valid', others: [] })
  }
  return days
}

export const seriesFor = (days: Map<string, Day> | undefined, from: string, to: string) =>
  daysBetween(from, to).map((d) => ({ d, v: days?.get(d)?.value ?? null }))

export function mean(vs: (number | null)[]): number | null {
  const x = vs.filter((v): v is number => v !== null)
  return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null
}
export function coverage(days: Map<string, Day> | undefined, from: string, to: string) {
  const all = daysBetween(from, to)
  return { have: all.filter((d) => days?.get(d)?.value !== null && days?.get(d) !== undefined).length, of: all.length }
}
// Which provider(s) a series came from, for the "source" note under a chart.
export function sources(days: Map<string, Day> | undefined): string[] {
  const s = new Set<string>()
  for (const d of days?.values() ?? []) if (d.provider) s.add(d.provider)
  return [...s]
}

// --- Weekly check-in figures --------------------------------------------------------------------------------

export type WeekFigure = {
  key: string; label: string; unit: string; dp: number; now: number | null; prev: number | null
  abs: number | null; pct: number | null; trend: 'up' | 'down' | 'flat' | null; have: number; of: number; source: string | null; note?: string
}
const round = (v: number | null, dp: number) => (v === null ? null : Math.round(v * 10 ** dp) / 10 ** dp)
function figure(key: string, label: string, unit: string, dp: number, now: number | null, prev: number | null, have: number, of: number, source: string | null, note?: string, pctOk = true): WeekFigure {
  const abs = now !== null && prev !== null ? round(now - prev, dp) : null
  const pct = pctOk && now !== null && prev !== null && prev !== 0 ? Math.round(((now - prev) / Math.abs(prev)) * 1000) / 10 : null
  const flat = abs === null ? null : Math.abs(abs) < 10 ** -dp || (pct !== null && Math.abs(pct) < 2)
  return { key, label, unit, dp, now: round(now, dp), prev: round(prev, dp), abs, pct, trend: abs === null ? null : flat ? 'flat' : abs > 0 ? 'up' : 'down', have, of, source, note }
}

export function weekFigures(o: { r: Resolved; client: string; weekStart: string; stepTarget: number | null; manual?: Partial<Record<'steps' | 'weight' | 'sleep_hours', Map<string, number>>> }): WeekFigure[] {
  const from = o.weekStart, to = addDaysIso(from, 6), pFrom = addDaysIso(from, -7), pTo = addDaysIso(from, -1)
  const get = (m: MetricKey) => o.r.get(o.client)?.get(m)
  const steps = o.manual?.steps ? withManual(o.r, o.client, 'steps', o.manual.steps) : get('steps')
  const sleep = o.manual?.sleep_hours ? withManual(o.r, o.client, 'sleep_total', o.manual.sleep_hours, 1 / 60) : get('sleep_total')
  const weight = o.manual?.weight ? withManual(o.r, o.client, 'weight', o.manual.weight) : get('weight')
  const vals = (d: Map<string, Day> | undefined, a: string, b: string) => seriesFor(d, a, b).map((x) => x.v)
  const src = (d: Map<string, Day> | undefined) => { const s = sources(d); return s.length ? s.join(', ') : null }
  const out: WeekFigure[] = []
  const cov = (d: Map<string, Day> | undefined) => coverage(d, from, to)

  const c = cov(steps)
  out.push(figure('steps', 'Average daily steps', 'steps', 0, mean(vals(steps, from, to)), mean(vals(steps, pFrom, pTo)), c.have, c.of, src(steps)))
  if (o.stepTarget) {
    const hit = (a: string, b: string) => { const v = vals(steps, a, b).filter((x): x is number => x !== null); return v.length ? (v.filter((x) => x >= o.stepTarget!).length / v.length) * 100 : null }
    out.push(figure('step_adherence', 'Step target days', '%', 0, hit(from, to), hit(pFrom, pTo), c.have, c.of, src(steps), `Target ${o.stepTarget.toLocaleString('en-GB')} steps; share of recorded days at or above it.`, false))
  }
  const s = cov(sleep)
  const hrs = (v: number | null) => (v === null ? null : v / 60)
  out.push(figure('sleep', 'Average sleep', 'h', 1, hrs(mean(vals(sleep, from, to))), hrs(mean(vals(sleep, pFrom, pTo))), s.have, s.of, src(sleep)))
  for (const m of ['recovery_score', 'readiness_score'] as MetricKey[]) {
    const d = get(m)
    if (!d?.size) continue
    const k = cov(d)
    out.push(figure(m, `Average ${METRIC[m].label.toLowerCase()}`, METRIC[m].unit === '%' ? '%' : '', 0, mean(vals(d, from, to)), mean(vals(d, pFrom, pTo)), k.have, k.of, src(d),
      'A provider’s own score. Compared only with the same provider.', false))
  }
  const rhr = get('resting_hr'), rk = cov(rhr)
  if (rhr?.size) out.push(figure('resting_hr', 'Average resting heart rate', 'bpm', 0, mean(vals(rhr, from, to)), mean(vals(rhr, pFrom, pTo)), rk.have, rk.of, src(rhr)))
  for (const m of ['hrv_rmssd', 'hrv_sdnn'] as MetricKey[]) {
    const d = get(m)
    if (!d?.size) continue
    const k = cov(d)
    out.push(figure(m, `Average ${METRIC[m].label.replace(/^./, (c) => c.toLowerCase())}`, 'ms', 0, mean(vals(d, from, to)), mean(vals(d, pFrom, pTo)), k.have, k.of, src(d),
      'Compared only with the same device and method.'))
  }
  const wk = cov(weight)
  const wNow = mean(vals(weight, from, to)), wPrev = mean(vals(weight, pFrom, pTo))
  if (weight?.size) out.push(figure('weight', 'Average weight', 'kg', 1, wNow, wPrev, wk.have, wk.of, src(weight), undefined, false))
  const wo = get('workout_duration')
  const count = (a: string, b: string) => daysBetween(a, b).reduce((n, d) => n + (wo?.get(d)?.value ? 1 : 0), 0)
  if (wo?.size) out.push(figure('workouts', 'Days with a recorded workout', 'days', 0, count(from, to), count(pFrom, pTo), 7, 7, src(wo), undefined, false))
  return out
}

// A short draft for the coach to edit. Plain facts, no causes claimed, no medical language.
export function weekDraft(name: string, figs: WeekFigure[]): string {
  const first = name.split(/\s+/)[0] ?? name
  const lines: string[] = []
  const f = (k: string) => figs.find((x) => x.key === k)
  const fmt = (x: WeekFigure, v: number | null) => (v === null ? '–' : `${v.toLocaleString('en-GB', { maximumFractionDigits: x.dp })}${x.unit === '%' ? '%' : x.unit ? ` ${x.unit}` : ''}`)
  const st = f('steps')
  if (st?.now !== null && st) lines.push(`Steps averaged ${fmt(st, st.now)} a day${st.prev !== null ? ` (${fmt(st, st.prev)} the week before)` : ''}.`)
  const ad = f('step_adherence')
  if (ad && ad.now !== null) lines.push(`Step target reached on ${Math.round((ad.now / 100) * ad.have)} of ${ad.have} recorded days.`)
  const sl = f('sleep')
  if (sl?.now !== null && sl) lines.push(`Sleep averaged ${fmt(sl, sl.now)}${sl.abs !== null && sl.trend !== 'flat' ? `, ${sl.abs > 0 ? 'up' : 'down'} ${Math.abs(Math.round(sl.abs * 60))} min on the week before` : ''}.`)
  const rec = f('recovery_score') ?? f('readiness_score')
  if (rec?.now !== null && rec) lines.push(`${rec.label.replace('Average ', '').replace(/^./, (c) => c.toUpperCase())} averaged ${fmt(rec, rec.now)}${rec.trend && rec.trend !== 'flat' ? ` (${rec.trend === 'up' ? 'higher' : 'lower'} than the week before)` : ''}.`)
  const w = f('weight')
  if (w?.now !== null && w && w.abs !== null) lines.push(`Average weight ${fmt(w, w.now)}, ${w.abs === 0 ? 'unchanged' : `${w.abs > 0 ? '+' : ''}${w.abs.toFixed(1)} kg`} on the week before.`)
  const low = figs.filter((x) => x.of === 7 && x.have < 5 && x.key !== 'workouts' && x.key !== 'step_adherence')
  if (low.length) lines.push(`Not every day was recorded (${low.map((x) => `${x.label.replace('Average ', '').toLowerCase()} ${x.have}/7`).join(', ')}), so read these as a partial picture.`)
  if (!lines.length) return `No device data was shared for this week, ${first}.`
  return `Hi ${first}, here is what your devices recorded this week. ${lines.join(' ')}`
}
