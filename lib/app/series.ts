// Time-series helpers for the chart kit. Pure, so aggregation and scales are tested.
import { weekStart } from '../domain/dates.ts'

export type Pt = { k: string; v: number | null; t?: number | null } // k: ISO date (a day, or a week's Monday)
export type Gran = 'day' | 'week' | 'month'
export type Bucket = { k: string; from: string; to: string; v: number | null; n: number; size: number; t: number | null; pv: number | null }

const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null)

// Rolls points into days, weeks (Monday start) or months. A bucket's value is the mean (or sum) of the
// recorded points only; `n` of `size` says how many were recorded. Nothing recorded gives null, not 0.
// The previous period is rolled up by the same positions, so bucket i compares with bucket i.
export function bucketise(points: Pt[], prev: (number | null)[] | null, gran: Gran, agg: 'mean' | 'sum'): Bucket[] {
  const out: Bucket[] = []
  const idx: number[][] = []
  points.forEach((p, i) => {
    const k = gran === 'day' ? p.k : gran === 'week' ? weekStart(p.k) : p.k.slice(0, 7) + '-01'
    if (out[out.length - 1]?.k !== k) { out.push({ k, from: p.k, to: p.k, v: null, n: 0, size: 0, t: null, pv: null }); idx.push([]) }
    out[out.length - 1]!.to = p.k
    idx[idx.length - 1]!.push(i)
  })
  out.forEach((b, j) => {
    const is = idx[j]!
    const vs = is.map((i) => points[i]!.v).filter((v): v is number => v !== null)
    const ts = is.map((i) => points[i]!.t).filter((v): v is number => v !== null && v !== undefined)
    const ps = prev ? is.map((i) => prev[i] ?? null).filter((v): v is number => v !== null) : []
    b.size = is.length
    b.n = vs.length
    b.v = vs.length ? (agg === 'sum' ? vs.reduce((s, v) => s + v, 0) : mean(vs)) : null
    b.t = mean(ts)
    b.pv = ps.length ? (agg === 'sum' ? ps.reduce((s, v) => s + v, 0) : mean(ps)) : null
  })
  return out
}

// Trailing average over `win` points, shown only when at least `min` of them were recorded.
export function rolling(vs: (number | null)[], win: number, min: number): (number | null)[] {
  return vs.map((_, i) => {
    const w = vs.slice(Math.max(0, i - win + 1), i + 1).filter((v): v is number => v !== null)
    return w.length >= min ? mean(w) : null
  })
}

// Round axis ends and about four ticks at 1, 2 or 5 × 10^k. Bars always start at zero.
export function niceScale(lo: number, hi: number, fromZero: boolean): { lo: number; hi: number; ticks: number[]; dp: number } {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1 }
  if (fromZero) lo = Math.min(0, lo)
  if (hi === lo) { hi = lo + 1; if (!fromZero) lo = lo - 1 }
  const raw = (hi - lo) / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw)!
  const a = fromZero ? Math.min(0, Math.floor(lo / step) * step) : Math.floor(lo / step) * step
  const z = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let t = a; t <= z + step / 2; t += step) ticks.push(Math.round(t / step) * step)
  const dp = Math.max(0, -Math.floor(Math.log10(step) + 1e-9) + (step / mag === 2.5 ? 1 : 0))
  return { lo: a, hi: z, ticks: ticks.map((t) => Number(t.toFixed(dp))), dp }
}
