'use client'
import Link from 'next/link'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { niceScale } from '@/lib/app/series'
import { rolling7, sourceText, hm, type DayPoint } from '@/lib/app/metric-detail'

const dLong = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const dShort = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

type Bucket = { k: string; to: string; v: number | null; n: number; avg: number | null; t: number | null; src: DayPoint['src']; provider: string | null; days: number }

// Weeks for long periods, so a year stays readable. A week's value is the mean of the days it has.
function bucketWeeks(points: DayPoint[], avg: (number | null)[]): Bucket[] {
  const out: Bucket[] = []
  for (let i = 0; i < points.length; i += 7) {
    const slice = points.slice(i, i + 7)
    const vs = slice.map((p) => p.v).filter((v): v is number => v !== null)
    const a = avg.slice(i, i + 7).filter((v): v is number => v !== null)
    out.push({ k: slice[0]!.d, to: slice[slice.length - 1]!.d, v: vs.length ? vs.reduce((x, y) => x + y, 0) / vs.length : null, n: vs.length, avg: a.length ? a[a.length - 1]! : null,
      t: slice.map((p) => p.t).filter((t): t is number => t !== null).pop() ?? null, src: null, provider: null, days: slice.length })
  }
  return out
}

export type MetricChartProps = {
  ws: string
  name: string; unit: string; dp: number; kind: 'bar' | 'line'; domain?: [number, number]
  points: DayPoint[]
  summaryValue: string; summaryLabel: string
  providers: Record<string, string>
  sleep?: boolean
  initialDate?: string // a day to open on (from Home), inspected straight away
}

// Bevel-style detail chart: the big figure above it reads the point under your finger. Drag across the plot (or use
// the arrow keys) to inspect a day; let go and it stays until you tap elsewhere or press Escape. Daily values and the
// 7-day average are drawn differently and named in the legend; the target is a labelled dashed line; days without an
// entry are gaps. Every number is also in the table underneath.
export function MetricChart(p: MetricChartProps) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(640)
  const [at, setAt] = useState<number | null>(() => {
    if (!p.initialDate || p.points.length > 92) return null
    const i = p.points.findIndex((x) => x.d === p.initialDate)
    return i >= 0 ? i : null
  })
  const [dragging, setDragging] = useState(false)
  const id = useId()
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e!.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const avg = useMemo(() => rolling7(p.points), [p.points])
  const weekly = p.points.length > 92
  const b: Bucket[] = useMemo(() => (weekly ? bucketWeeks(p.points, avg)
    : p.points.map((x, i) => ({ k: x.d, to: x.d, v: x.v, n: x.v === null ? 0 : 1, avg: avg[i] ?? null, t: x.t, src: x.src, provider: x.provider, days: 1 }))), [p.points, avg, weekly])
  const showAvg = p.kind === 'bar' ? !weekly && p.points.length >= 14 : !weekly
  const n = b.length
  const vals = b.flatMap((x) => [x.v, x.t, showAvg ? x.avg : null]).filter((v): v is number => v !== null)
  const has = b.some((x) => x.v !== null)
  const sc = p.domain ? { lo: p.domain[0], hi: p.domain[1], ticks: Array.from({ length: p.domain[1] - p.domain[0] + 1 }, (_, i) => p.domain![0] + i) }
    : niceScale(p.kind === 'bar' ? 0 : Math.min(...vals), Math.max(...vals, p.kind === 'bar' ? 1 : -Infinity), p.kind === 'bar')
  const h = w < 480 ? 200 : 240
  const m = { l: 8, r: 44, t: 12, b: 24 }
  const iw = w - m.l - m.r, ih = h - m.t - m.b
  const x = (i: number) => m.l + (n <= 1 ? iw / 2 : (i + 0.5) * (iw / n))
  const y = (v: number) => m.t + ih - ((v - sc.lo) / (sc.hi - sc.lo || 1)) * ih
  const bw = Math.max(2, Math.min(28, (iw / n) * 0.62))
  const fmt = (v: number) => (p.sleep ? hm(v) : `${v.toLocaleString('en-GB', { minimumFractionDigits: p.dp, maximumFractionDigits: p.dp })}${p.unit ? ` ${p.unit}` : ''}`)

  const path = (vs: (number | null)[]) => {
    let d = '', open = false
    vs.forEach((v, i) => { if (v === null) { open = false; return } d += `${open ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; open = true })
    return d.trim()
  }
  const tgt = b.map((q) => q.t)
  const lastT = [...tgt].reverse().find((t) => t !== null) ?? null

  const pick = (clientX: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    const i = Math.floor(((clientX - r.left - m.l) / iw) * n)
    setAt(Math.max(0, Math.min(n - 1, i)))
  }
  const onKey = (e: React.KeyboardEvent) => {
    const cur = at ?? n - 1
    const go = (i: number) => { e.preventDefault(); setAt(Math.max(0, Math.min(n - 1, i))) }
    if (e.key === 'ArrowLeft') go(cur - 1)
    else if (e.key === 'ArrowRight') go(cur + 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(n - 1)
    else if (e.key === 'Escape') setAt(null)
  }
  const cur = at === null ? null : b[at]!
  const label = cur ? (weekly ? `Week of ${dShort(cur.k)}` : dLong(cur.k)) : p.summaryLabel
  const value = cur ? (cur.v === null ? 'No entry' : fmt(cur.v)) : p.summaryValue
  const valueText = cur ? `${label}: ${value}` : `${p.summaryLabel}: ${p.summaryValue}`
  // Labels on the x axis: about five, at evenly spaced buckets.
  const every = Math.max(1, Math.ceil(n / (w < 480 ? 4 : 6)))

  return (
    <div className="mchart">
      <div className="mchart-read" aria-live="polite">
        <span className="mchart-label">{label}</span>
        <strong className={`mchart-value${cur && cur.v === null ? ' none' : ''}`}>{value}</strong>
        <span className="mchart-sub">
          {cur && !weekly && cur.v !== null ? sourceText(cur, p.providers) : cur && weekly ? `${cur.n} of ${cur.days} days logged` : '\u00a0'}
          {cur && !weekly ? (
            <> · <Link href={cur.src === 'device' ? `/c/${p.ws}/devices` : `/c/${p.ws}?date=${cur.k}#daily`}>{cur.src === 'device' ? 'Device details' : `Open ${dShort(cur.k)}`}</Link></>
          ) : null}
        </span>
      </div>

      <div ref={box} className={`mchart-plot${dragging ? ' drag' : ''}`} tabIndex={0} role="slider" aria-label={`${p.name}. Use the arrow keys to read each ${weekly ? 'week' : 'day'}.`}
        aria-valuemin={0} aria-valuemax={Math.max(0, n - 1)} aria-valuenow={at ?? n - 1} aria-valuetext={valueText} aria-describedby={`${id}-tbl`}
        onKeyDown={onKey}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); setDragging(true); pick(e.clientX) }}
        onPointerMove={(e) => { if (dragging || e.pointerType === 'mouse') pick(e.clientX) }}
        onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse' && !dragging) setAt(null) }}>
        <svg width={w} height={h} aria-hidden="true">
          {sc.ticks.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} className="mc-grid" />
              <text x={w - m.r + 6} y={y(t) + 4} className="mc-tick">{p.sleep ? `${t} h` : t.toLocaleString('en-GB')}</text>
            </g>
          ))}
          {lastT !== null ? (
            <g className="mc-target">
              <path d={path(tgt)} />
              <text x={m.l + 4} y={y(lastT) - 6}>Target {fmt(lastT)}</text>
            </g>
          ) : null}
          {p.kind === 'bar' ? b.map((q, i) => q.v === null ? null : (
            <rect key={q.k} className={`mc-bar${at === i ? ' on' : ''}${q.t !== null && q.v >= q.t ? ' hit' : ''}`} x={x(i) - bw / 2} y={y(q.v)} width={bw} height={Math.max(1, y(sc.lo) - y(q.v))} rx={Math.min(4, bw / 2)} />
          )) : (
            <>
              <path d={path(b.map((q) => q.v))} className={`mc-line${showAvg ? ' faint' : ''}`} />
              {b.map((q, i) => q.v === null ? null : <circle key={q.k} cx={x(i)} cy={y(q.v)} r={at === i ? 4.5 : n > 60 ? 1.6 : 2.6} className={`mc-dot${at === i ? ' on' : ''}`} />)}
            </>
          )}
          {showAvg ? <path d={path(b.map((q) => q.avg))} className="mc-avg" /> : null}
          {cur ? <line x1={x(at!)} x2={x(at!)} y1={m.t} y2={h - m.b} className="mc-rule" /> : null}
          {b.map((q, i) => (i % every === (n - 1) % every ? <text key={q.k} x={x(i)} y={h - 6} className="mc-x" textAnchor="middle">{dShort(q.k)}</text> : null))}
        </svg>
        {!has ? <p className="mchart-empty">Nothing recorded in this period.</p> : null}
      </div>

      <ul className="mchart-legend" aria-label="Key">
        <li><span className={`k ${p.kind}`} aria-hidden="true" />{weekly ? 'Weekly average' : 'Daily'}</li>
        {showAvg ? <li><span className="k avg" aria-hidden="true" />7-day average</li> : null}
        {lastT !== null ? <li><span className="k tgt" aria-hidden="true" />Target<span className="ph-only"> {fmt(lastT)}</span></li> : null}
        <li className="muted">Gaps are days with no entry</li>
      </ul>

      <details className="mchart-table" id={`${id}-tbl`}>
        <summary>Show as a table</summary>
        <div className="scroll">
          <table>
            <thead><tr><th scope="col">{weekly ? 'Week of' : 'Date'}</th><th scope="col" className="num">{p.name}</th>{showAvg ? <th scope="col" className="num">7-day average</th> : null}<th scope="col">{weekly ? 'Days logged' : 'Source'}</th></tr></thead>
            <tbody>
              {[...b].reverse().map((q) => (
                <tr key={q.k}>
                  <th scope="row">{weekly ? dShort(q.k) : dLong(q.k)}</th>
                  <td className="num">{q.v === null ? '–' : fmt(q.v)}</td>
                  {showAvg ? <td className="num">{q.avg === null ? '–' : fmt(q.avg)}</td> : null}
                  <td>{weekly ? `${q.n} of ${q.days}` : q.v === null ? 'No entry' : sourceText(q, p.providers)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
