// Client metric detail: which measures have a detail page, their periods, and the figures shown above the
// chart. Plain module (no React, no server imports) so the page, the chart and the tests share it.
import type { MetricKey } from '../wearables/catalogue.ts'

export type DetailKey = 'weight' | 'steps' | 'sleep' | 'energy' | 'hunger' | 'resting_hr' | 'hrv_rmssd' | 'active_energy' | 'body_fat'
export type DetailDef = {
  key: DetailKey; label: string; unit: string; dp: number; kind: 'bar' | 'line'
  daily?: 'weight' | 'steps' | 'sleep_hours' | 'energy' | 'hunger' // the client's own daily-log measure
  wearable?: MetricKey; factor?: number // device measure and its conversion into this page's unit
  domain?: [number, number]; better: 'up' | 'down' | 'none'; avgName: string; agg: 'mean' | 'sum'
}

export const DETAILS: DetailDef[] = [
  { key: 'steps', label: 'Steps', unit: 'steps', dp: 0, kind: 'bar', daily: 'steps', wearable: 'steps', factor: 1, better: 'up', avgName: 'Daily average', agg: 'mean' },
  { key: 'sleep', label: 'Sleep', unit: 'h', dp: 1, kind: 'bar', daily: 'sleep_hours', wearable: 'sleep_total', factor: 1 / 60, better: 'up', avgName: 'Nightly average', agg: 'mean' },
  { key: 'weight', label: 'Body weight', unit: 'kg', dp: 1, kind: 'line', daily: 'weight', wearable: 'weight', factor: 1, better: 'none', avgName: '7-day average', agg: 'mean' },
  { key: 'energy', label: 'Energy', unit: '', dp: 1, kind: 'line', daily: 'energy', domain: [1, 5], better: 'up', avgName: 'Average', agg: 'mean' },
  { key: 'hunger', label: 'Hunger', unit: '', dp: 1, kind: 'line', daily: 'hunger', domain: [1, 5], better: 'none', avgName: 'Average', agg: 'mean' },
  { key: 'resting_hr', label: 'Resting heart rate', unit: 'bpm', dp: 0, kind: 'line', wearable: 'resting_hr', factor: 1, better: 'down', avgName: 'Average', agg: 'mean' },
  { key: 'hrv_rmssd', label: 'Heart rate variability', unit: 'ms', dp: 0, kind: 'line', wearable: 'hrv_rmssd', factor: 1, better: 'up', avgName: 'Average', agg: 'mean' },
  { key: 'active_energy', label: 'Active calories', unit: 'kcal', dp: 0, kind: 'bar', wearable: 'active_energy', factor: 1, better: 'up', avgName: 'Daily average', agg: 'mean' },
  { key: 'body_fat', label: 'Body fat', unit: '%', dp: 1, kind: 'line', wearable: 'body_fat', factor: 1, better: 'none', avgName: 'Average', agg: 'mean' },
]
export const detailOf = (k: string) => DETAILS.find((d) => d.key === k) ?? null
// The daily-log key ('sleep_hours') to its page ('sleep').
export const detailForDaily = (k: string) => DETAILS.find((d) => d.daily === k)?.key ?? null

export const PERIODS = [
  { k: '7', days: 7, label: '7D', long: 'last 7 days' },
  { k: '30', days: 30, label: '30D', long: 'last 30 days' },
  { k: '90', days: 90, label: '90D', long: 'last 90 days' },
  { k: '180', days: 180, label: '6M', long: 'last 6 months' },
  { k: '365', days: 365, label: '1Y', long: 'last year' },
] as const
export type PeriodKey = (typeof PERIODS)[number]['k']
export const periodOf = (k: string | undefined) => PERIODS.find((p) => p.k === k) ?? PERIODS[1]

// Where a value came from. 'confirmed' = a device reading the client accepted into their log.
export type Source = 'manual' | 'confirmed' | 'device'
export type DayPoint = { d: string; v: number | null; src: Source | null; provider: string | null; t: number | null }

const mean = (vs: number[]) => (vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null)

// Trailing 7-day average that needs at least 3 entries, so two odd days don't make a trend. Missing stays missing.
export function rolling7(points: { v: number | null }[]): (number | null)[] {
  return points.map((_, i) => {
    const w = points.slice(Math.max(0, i - 6), i + 1).map((p) => p.v).filter((v): v is number => v !== null)
    return w.length >= 3 ? mean(w) : null
  })
}

export type Summary = { latest: DayPoint | null; avg: number | null; prevAvg: number | null; change: number | null; logged: number; days: number; target: number | null; hit: number | null }

// The figures above the chart: the latest entry, the period's average, the change against the period before
// (for weight, the change in the 7-day average across the period, which ignores day-to-day water swings).
export function summarise(points: DayPoint[], prev: DayPoint[], def: Pick<DetailDef, 'key'>): Summary {
  const vals = points.map((p) => p.v).filter((v): v is number => v !== null)
  const latest = [...points].reverse().find((p) => p.v !== null) ?? null
  const avg = mean(vals)
  const prevAvg = mean(prev.map((p) => p.v).filter((v): v is number => v !== null))
  let change: number | null = avg !== null && prevAvg !== null ? avg - prevAvg : null
  if (def.key === 'weight') {
    const r = rolling7(points).filter((v): v is number => v !== null)
    change = r.length >= 2 ? r[r.length - 1]! - r[0]! : null
  }
  const withTarget = points.filter((p) => p.v !== null && p.t !== null)
  const target = [...points].reverse().find((p) => p.t !== null)?.t ?? null
  return { latest, avg, prevAvg, change, logged: vals.length, days: points.length, target, hit: withTarget.length ? withTarget.filter((p) => p.v! >= p.t!).length : null }
}

// "+0.4 kg" / "−1,250 steps", with the sign spelt out and the unit kept.
export function signed(n: number, dp: number, unit: string): string {
  const r = Number(n.toFixed(dp))
  const s = Math.abs(r).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp })
  return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${s}${unit ? ` ${unit}` : ''}`
}

export function sourceText(p: Pick<DayPoint, 'src' | 'provider'>, names: Record<string, string> = {}): string {
  const n = p.provider ? names[p.provider] ?? p.provider : 'device'
  if (p.src === 'manual') return 'Logged by you'
  if (p.src === 'confirmed') return `From ${n}, confirmed by you`
  if (p.src === 'device') return `From ${n}`
  return 'No entry'
}

// Hours as "7 h 25 min", for sleep.
export function hm(hours: number): string {
  const m = Math.round(hours * 60)
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}
