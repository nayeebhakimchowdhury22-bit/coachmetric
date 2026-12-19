'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, weekStart } from '@/lib/domain/dates'
import { weekStat, signed, type DayWeight } from '@/lib/app/flags'
import { fromKg, weightUnit, type Units } from '@/lib/domain/units'

type Range = '5w' | '12w' | 'phase' | 'all'
type View = 'week' | 'day'
const RANGES: { k: Range; label: string }[] = [{ k: '5w', label: '5 weeks' }, { k: '12w', label: '12 weeks' }, { k: 'phase', label: 'Phase' }, { k: 'all', label: 'All' }]
const short = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

type Pt = { key: string; label: string; v: number | null; days?: number; rate?: number | null; inReview: boolean }

// CM09 weight trend. Weekly means (or single days) over 5 or 12 weeks, the phase, or all history.
// Gaps stay gaps. Hover, tap or arrow keys show the dates, value, coverage and rate; the same numbers
// are in the table underneath. One series in one colour, so there is no legend to decode.
export function WeightTrend({ days, units, today, reviewWeek, phase }: {
  days: DayWeight[]; units: Units; today: string; reviewWeek?: string | null
  phase: { name: string; starts_on: string; ends_on: string | null } | null
}) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(640)
  const [range, setRange] = useState<Range>('5w')
  const [view, setView] = useState<View>('week')
  const [shift, setShift] = useState(0)
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e!.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const anchor = weekStart(reviewWeek ?? today)
  const first = days.length ? weekStart(days[0]!.date) : anchor
  const [from, to] = useMemo((): [string, string] => {
    if (range === 'phase' && phase) return [weekStart(phase.starts_on), weekStart(phase.ends_on ?? today)]
    if (range === 'all') return [first < anchor ? first : anchor, anchor]
    const n = range === '5w' ? 5 : 12
    const end = addDays(anchor, 7 * n * shift)
    return [addDays(end, -7 * (n - 1)), end]
  }, [range, phase, today, first, anchor, shift])

  const pts: Pt[] = useMemo(() => {
    const out: Pt[] = []
    const rev = reviewWeek ? weekStart(reviewWeek) : null
    if (view === 'week') {
      for (let wk = from; wk <= to; wk = addDays(wk, 7)) {
        const s = weekStat(days, wk), p = weekStat(days, addDays(wk, -7))
        const rate = s.mean !== null && p.mean !== null && p.mean > 0 ? (100 * (s.mean - p.mean)) / p.mean : null
        out.push({ key: wk, label: short(wk), v: s.mean, days: s.days, rate, inReview: wk === rev })
      }
    } else {
      const map = new Map(days.map((d) => [d.date, d.kg]))
      for (let d = from, end = addDays(to, 6); d <= end && d <= today; d = addDays(d, 1)) {
        out.push({ key: d, label: short(d), v: map.get(d) ?? null, inReview: !!rev && d >= rev && d <= addDays(rev, 6) })
      }
    }
    return out
  }, [view, from, to, days, reviewWeek, today])

  const u = weightUnit(units)
  const disp = (kg: number) => fromKg(kg, units)
  const vals = pts.flatMap((p) => (p.v === null ? [] : [disp(p.v)]))
  const lo = vals.length ? Math.floor(Math.min(...vals) - 0.5) : 0
  const hi = vals.length ? Math.ceil(Math.max(...vals) + 0.5) : 1
  const h = w < 480 ? 200 : 240
  const m = { l: 44, r: 12, t: 12, b: 28 }
  const iw = w - m.l - m.r, ih = h - m.t - m.b
  const n = pts.length
  const x = (i: number) => m.l + (n === 1 ? iw / 2 : (i * iw) / (n - 1))
  const y = (v: number) => m.t + ih - ((v - lo) / (hi - lo || 1)) * ih
  let d = '', pen = false
  pts.forEach((p, i) => {
    if (p.v === null) { pen = false; return }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(disp(p.v)).toFixed(1)}`; pen = true
  })
  const step = (hi - lo) / 3
  const ticks = [0, 1, 2, 3].map((k) => Math.round((lo + k * step) * 10) / 10)
  const every = Math.max(1, Math.ceil(n / (w < 480 ? 4 : 7)))
  const band = pts.map((p, i) => (p.inReview ? i : -1)).filter((i) => i >= 0)
  const pick = (clientX: number) => {
    const r = box.current!.getBoundingClientRect()
    setAt(Math.min(n - 1, Math.max(0, Math.round(((clientX - r.left - m.l) / iw) * (n - 1)))))
  }
  const p = at === null ? null : pts[at] ?? null
  const tipLeft = at === null ? 0 : Math.min(Math.max(x(at) - 90, 0), w - 196)
  const fmt = (kg: number | null) => (kg === null ? 'No weigh-in' : `${disp(kg).toFixed(1)} ${u}`)
  const canShift = range === '5w' || range === '12w'

  return (
    <div className="chartbox" ref={box}>
      <div className="trendbar">
        <div className="segtabs" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.k} type="button" aria-pressed={range === r.k} disabled={r.k === 'phase' && !phase}
              title={r.k === 'phase' && !phase ? 'Set a phase on the client page first' : undefined}
              onClick={() => { setRange(r.k); setShift(0); setAt(null) }}>{r.label}</button>
          ))}
        </div>
        <div className="segtabs" role="group" aria-label="Show">
          {(['week', 'day'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setAt(null) }}>{v === 'week' ? 'Weekly' : 'Daily'}</button>)}
        </div>
      </div>
      <div className="spread small">
        <span className="muted">{short(from)} to {short(addDays(to, 6))}{range === 'phase' && phase ? ` · ${phase.name}` : ''}</span>
        {canShift ? (
          <span>
            <button type="button" className="btn small secondary" onClick={() => { setShift((s) => s - 1); setAt(null) }}>← Earlier</button>{' '}
            <button type="button" className="btn small secondary" disabled={shift >= 0} onClick={() => { setShift((s) => Math.min(0, s + 1)); setAt(null) }}>Later →</button>
          </span>
        ) : null}
      </div>
      {!vals.length ? <p className="empty">No weigh-ins in this period.</p> : (
        <div style={{ position: 'relative' }}>
          <svg width={w} height={h} role="img" tabIndex={0}
            aria-label={`Body weight, ${view === 'week' ? 'weekly average' : 'each day'}, ${short(from)} to ${short(addDays(to, 6))}. Use the arrow keys to read each point, or open the table below.`}
            onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') setAt((a) => Math.min(n - 1, (a ?? -1) + 1))
              else if (e.key === 'ArrowLeft') setAt((a) => Math.max(0, (a ?? n) - 1))
              else return
              e.preventDefault()
            }}>
            {band.length ? (
              <rect x={x(band[0]!) - (n > 1 ? iw / (n - 1) / 2 : 12)} width={(band.length - 1) * (n > 1 ? iw / (n - 1) : 0) + (n > 1 ? iw / (n - 1) : 24)}
                y={m.t} height={ih} fill="var(--s1)" opacity={0.08} rx={6} />
            ) : null}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} stroke={t === ticks[0] ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
                <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tick">{t.toFixed(1)}</text>
              </g>
            ))}
            {pts.map((pt, i) => ((i % every === 0 && n - 1 - i >= every) || i === n - 1 ? (
              <text key={pt.key} x={x(i)} y={h - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="tick">{pt.label}</text>
            ) : null))}
            <path d={d} fill="none" stroke="var(--s1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {pts.map((pt, i) => (pt.v === null ? null : (
              <circle key={pt.key} cx={x(i)} cy={y(disp(pt.v))} r={view === 'week' || n < 50 ? 4 : 2.5} fill="var(--s1)" stroke="var(--card)" strokeWidth={2} />
            )))}
            {at !== null ? <line x1={x(at)} x2={x(at)} y1={m.t} y2={m.t + ih} stroke="var(--axis)" strokeWidth={1} /> : null}
          </svg>
          {p ? (
            <div className="tip" style={{ left: tipLeft }} aria-live="polite">
              <strong>{view === 'week' ? `${short(p.key)} to ${short(addDays(p.key, 6))}` : long(p.key)}{p.inReview ? ' · review week' : ''}</strong>
              <span>{view === 'week' ? 'Average' : 'Weight'} <b>{fmt(p.v)}</b></span>
              {view === 'week' ? <span>Days weighed <b>{p.days}/7</b></span> : null}
              {view === 'week' ? <span>vs week before <b>{p.rate == null ? '–' : `${signed(p.rate, 2)}%`}</b></span> : null}
            </div>
          ) : null}
        </div>
      )}
      <details className="tableview">
        <summary>Show as a table</summary>
        <div className="scroll">
          <table>
            <thead><tr><th scope="col">{view === 'week' ? 'Week of' : 'Date'}</th><th scope="col" className="num">{view === 'week' ? `Average (${u})` : `Weight (${u})`}</th>{view === 'week' ? <><th scope="col" className="num">Days</th><th scope="col" className="num">Change</th></> : null}</tr></thead>
            <tbody>{[...pts].reverse().map((pt) => (
              <tr key={pt.key} className={pt.inReview ? 'hl' : undefined}>
                <td>{view === 'week' ? pt.label : long(pt.key)}</td>
                <td className="num">{pt.v === null ? '–' : disp(pt.v).toFixed(1)}</td>
                {view === 'week' ? <><td className="num">{pt.days}/7</td><td className="num">{pt.rate == null ? '–' : `${signed(pt.rate, 2)}%`}</td></> : null}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
