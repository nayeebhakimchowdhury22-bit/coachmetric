'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { bucketise, rolling, niceScale, type Gran, type Pt } from '@/lib/app/series'

const dShort = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dLong = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const mLabel = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })

export type SeriesProps = {
  name: string // what is measured, e.g. "Steps"
  unit: string // shown after values, e.g. "steps", "kg", "h"; '' for none
  dp: number // decimal places
  points: Pt[] // one per day (or per week when step is 'week'), oldest first; v null = nothing recorded
  prev?: (number | null)[] // the period before, same length, for comparison
  step?: 'day' | 'week'
  kind: 'line' | 'bar'
  agg?: 'mean' | 'sum' // how days roll up into weeks and months
  avg7?: boolean // offer a 7-day rolling average (daily view)
  domain?: [number, number] // fixed scale, e.g. 1 to 5
  targetName?: string // what the dashed line is, e.g. "Target" or "Phase plan"
  periodName: string // e.g. "last 12 weeks"
  empty: string
  defaultGran?: Gran
  headline?: 'mean' | 'trend' // trend: the latest 7-day average and its change over the period (body weight)
  mark?: { from: string; to: string; label: string } // a span to shade, e.g. the week a check-in covers
}

// One measure over time. Days, weeks or months; optional 7-day average, target line and the previous
// period for comparison. Missing days are gaps (lines) or open markers (bars), never zeros. Hover, tap
// or the arrow keys read each point; the same numbers are in the table underneath.
export function Series(p: SeriesProps) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(640)
  const step = p.step ?? 'day'
  const [gran, setGran] = useState<Gran>(step === 'week' ? 'week' : p.defaultGran ?? (p.points.length > 120 ? 'week' : 'day'))
  const [avg, setAvg] = useState(!!p.avg7)
  const [cmp, setCmp] = useState(false)
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e!.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => setAt(null), [gran, avg, cmp])

  const agg = p.agg ?? 'mean'
  const b = useMemo(() => bucketise(p.points, p.prev ?? null, step === 'week' ? 'week' : gran, agg), [p.points, p.prev, gran, agg, step])
  const roll = useMemo(() => (gran === 'day' && avg && step === 'day' ? rolling(p.points.map((x) => x.v), 7, 3) : null), [gran, avg, step, p.points])
  const showCmp = cmp && !!p.prev
  const n = b.length
  const fmt = (v: number) => `${v.toLocaleString('en-GB', { minimumFractionDigits: p.dp, maximumFractionDigits: p.dp })}${p.unit ? ` ${p.unit}` : ''}`
  const has = b.some((x) => x.v !== null)

  const vals = [...b.flatMap((x) => [x.v, x.t]), ...(showCmp ? b.map((x) => x.pv) : []), ...(roll ?? [])].filter((v): v is number => v !== null && v !== undefined)
  const sc = p.domain ? { lo: p.domain[0], hi: p.domain[1], ticks: Array.from({ length: p.domain[1] - p.domain[0] + 1 }, (_, i) => p.domain![0] + i), dp: 0 } : niceScale(p.kind === 'bar' ? 0 : Math.min(...vals), Math.max(...vals, p.kind === 'bar' ? 1 : -Infinity), p.kind === 'bar')
  const h = w < 480 ? 180 : 220
  const m = { l: 48, r: 10, t: 10, b: 26 }
  const iw = w - m.l - m.r, ih = h - m.t - m.b
  const bw = iw / Math.max(1, n)
  const x = (i: number) => m.l + (i + 0.5) * bw
  const y = (v: number) => m.t + ih - ((v - sc.lo) / (sc.hi - sc.lo || 1)) * ih
  const line = (vs: (number | null | undefined)[]) => {
    let d = '', pen = false
    vs.forEach((v, i) => { if (v == null) { pen = false; return } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true })
    return d
  }
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))))
  const barW = Math.max(2, Math.min(22, bw * (n > 60 ? 0.8 : 0.66)))
  const r = Math.min(3, barW / 2)
  const label = (k: string) => (gran === 'month' ? mLabel(k) : dShort(k))
  const span = (i: number) => {
    const x0 = b[i]!
    if (gran === 'day' && step === 'day') return dLong(x0.k)
    if (gran === 'month') return mLabel(x0.k)
    return `${dShort(x0.from)} to ${dShort(x0.to)}`
  }

  // Headline: the average (or total) over the period, and against the period before.
  const recorded = p.points.filter((x) => x.v !== null)
  const total = recorded.reduce((s, x) => s + (x.v as number), 0)
  const head = recorded.length ? (agg === 'sum' ? total : total / recorded.length) : null
  const prevRec = (p.prev ?? []).filter((v): v is number => v !== null)
  const prevHead = prevRec.length ? (agg === 'sum' ? prevRec.reduce((s, v) => s + v, 0) : prevRec.reduce((s, v) => s + v, 0) / prevRec.length) : null
  const round = (v: number) => Number(v.toFixed(p.dp))
  const delta = head !== null && prevHead !== null ? round(head) - round(prevHead) : null
  // Trend headline: latest 7-day average (at least 3 entries) and the change from the first one in the period.
  const trend = useMemo(() => {
    if (p.headline !== 'trend') return null
    const r7 = rolling(p.points.map((x) => x.v), 7, 3)
    const firstI = r7.findIndex((v) => v !== null)
    let lastI = -1
    r7.forEach((v, i) => { if (v !== null) lastI = i })
    return lastI < 0 ? null : { now: r7[lastI]!, at: p.points[lastI]!.k, change: lastI > firstI ? round(r7[lastI]!) - round(r7[firstI]!) : null, since: p.points[firstI]!.k }
  }, [p.headline, p.points]) // eslint-disable-line react-hooks/exhaustive-deps
  const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v))}`

  const pick = (clientX: number) => {
    const rect = box.current!.querySelector('svg')!.getBoundingClientRect()
    setAt(Math.min(n - 1, Math.max(0, Math.floor((clientX - rect.left - m.l) / bw))))
  }
  const cur = at === null ? null : b[at] ?? null
  const tipLeft = at === null ? 0 : Math.min(Math.max(x(at) - 100, 0), w - 210)
  const many = n > 70
  const inMark = (i: number) => !!p.mark && b[i]!.from <= p.mark.to && b[i]!.to >= p.mark.from
  const marked = p.mark ? b.map((_, i) => i).filter(inMark) : []

  return (
    <div className="series" ref={box}>
      <div className="serieshead">
        <div className="seriesfig">
          {trend ? (
            <><strong>{fmt(trend.now)}</strong> <span className="muted">7-day average to {dShort(trend.at)}</span>
              {trend.change !== null ? <span className="muted"> · {signed(trend.change)} since {dShort(trend.since)}</span> : null}</>
          ) : p.headline === 'trend' && head !== null ? <span className="muted">Not enough weigh-ins for a 7-day average {p.periodName}</span>
          : head === null ? <span className="muted">No entries {p.periodName}</span> : (
            <><strong>{fmt(head)}</strong> <span className="muted">{agg === 'sum' ? `in total ${p.periodName}` : `${step === 'week' ? 'a week' : 'a day'} on average, ${recorded.length} of ${p.points.length} ${step === 'week' ? 'weeks' : 'days'} recorded`}</span>
              {p.prev ? <span className="muted"> · {delta === null ? 'nothing recorded the period before' : <>{signed(delta)} vs the period before</>}</span> : null}</>
          )}
        </div>
        <div className="seriesctl">
          {step === 'day' ? (
            <span className="segb" role="group" aria-label={`${p.name}: group by`}>
              {(['day', 'week', 'month'] as const).map((g) => <button key={g} type="button" aria-pressed={gran === g} onClick={() => setGran(g)}>{g === 'day' ? 'Daily' : g === 'week' ? 'Weekly' : 'Monthly'}</button>)}
            </span>
          ) : null}
          {p.avg7 && step === 'day' ? <button type="button" className="togb" aria-pressed={avg && gran === 'day'} disabled={gran !== 'day'} onClick={() => setAvg((v) => !v)}>7-day average</button> : null}
          {p.prev ? <button type="button" className="togb" aria-pressed={cmp} onClick={() => setCmp((v) => !v)}>Compare</button> : null}
        </div>
      </div>
      {!has ? <p className="seriesempty">{p.empty}</p> : (
        <div className="seriesplot">
          <svg width={w} height={h} role="img" tabIndex={0}
            aria-label={`${p.name}, ${gran === 'day' ? 'each day' : gran === 'week' ? 'weekly' : 'monthly'}, ${p.periodName}. Arrow keys read each point; the table below has every value.`}
            onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') setAt((a) => Math.min(n - 1, (a ?? -1) + 1))
              else if (e.key === 'ArrowLeft') setAt((a) => Math.max(0, (a ?? n) - 1))
              else if (e.key === 'Home') setAt(0)
              else if (e.key === 'End') setAt(n - 1)
              else if (e.key === 'Escape') setAt(null)
              else return
              e.preventDefault()
            }}>
            {sc.ticks.map((t) => (
              <g key={t}>
                <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} stroke={t === sc.lo ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
                <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tick">{t.toLocaleString('en-GB', { maximumFractionDigits: sc.dp })}</text>
              </g>
            ))}
            {b.map((pt, i) => (i % every === 0 ? <text key={pt.k} x={x(i)} y={h - 8} textAnchor="middle" className="tick">{label(pt.k)}</text> : null))}
            {marked.length ? (
              <g className="markband">
                <rect x={x(marked[0]!) - bw / 2} y={m.t} width={bw * marked.length} height={ih} />
                <text x={x(marked[0]!) - bw / 2 + 4} y={m.t + 11} className="tick">{p.mark!.label}</text>
              </g>
            ) : null}
            {at !== null ? <rect x={x(at) - bw / 2} y={m.t} width={bw} height={ih} fill="var(--hover)" /> : null}

            {p.kind === 'bar' ? b.map((pt, i) => {
              const cx = x(i)
              if (pt.v === null) return <line key={pt.k} className="nodata" x1={cx - barW / 2 + 1} x2={cx + barW / 2 - 1} y1={y(sc.lo) - 1.5} y2={y(sc.lo) - 1.5} />
              const top = y(pt.v), base = y(sc.lo), hh = Math.max(0, base - top)
              if (hh < 1.5) return <rect key={pt.k} x={cx - barW / 2} y={base - 1.5} width={barW} height={1.5} fill="var(--s1)" />
              const rr = Math.min(r, hh)
              return <path key={pt.k} fill="var(--s1)" opacity={at === null || at === i ? 1 : 0.55}
                d={`M${cx - barW / 2},${base}V${top + rr}Q${cx - barW / 2},${top} ${cx - barW / 2 + rr},${top}H${cx + barW / 2 - rr}Q${cx + barW / 2},${top} ${cx + barW / 2},${top + rr}V${base}Z`} />
            }) : (
              <>
                <path d={line(b.map((pt) => pt.v))} fill="none" stroke="var(--s1)" strokeWidth={roll ? 1 : 2} strokeOpacity={roll ? 0.45 : 1} strokeLinejoin="round" strokeLinecap="round" />
                {b.map((pt, i) => {
                  if (pt.v === null) return null
                  const alone = (i === 0 || b[i - 1]!.v === null) && (i === n - 1 || b[i + 1]!.v === null)
                  if (many && !alone && at !== i) return null
                  return <circle key={pt.k} cx={x(i)} cy={y(pt.v)} r={at === i ? 4.5 : roll ? 2.5 : 3.5} fill="var(--s1)" fillOpacity={roll && at !== i ? 0.5 : 1} stroke="var(--card)" strokeWidth={roll ? 1 : 2} />
                })}
                {roll ? <path d={line(roll)} fill="none" stroke="var(--s1)" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" /> : null}
              </>
            )}
            {b.map((pt, i) => (pt.t == null ? null : (
              <line key={`t${pt.k}`} x1={x(i) - bw / 2} x2={x(i) + bw / 2} y1={y(pt.t)} y2={y(pt.t)} stroke="var(--ink)" strokeOpacity={0.55} strokeWidth={1.25} strokeDasharray="4 3" />
            )))}
            {showCmp ? (p.kind === 'bar'
              ? b.map((pt, i) => (pt.pv == null ? null : <line key={`p${pt.k}`} x1={x(i) - barW / 2 - 2} x2={x(i) + barW / 2 + 2} y1={y(pt.pv)} y2={y(pt.pv)} stroke="var(--s2)" strokeWidth={2} />))
              : <path d={line(b.map((pt) => pt.pv))} fill="none" stroke="var(--s2)" strokeWidth={1.75} strokeDasharray="5 3" strokeLinejoin="round" />) : null}
            {at !== null ? <line x1={x(at)} x2={x(at)} y1={m.t} y2={m.t + ih} stroke="var(--axis)" strokeWidth={1} /> : null}
          </svg>
          {cur ? (
            <div className="tip" style={{ left: tipLeft }} aria-live="polite">
              <strong>{span(at!)}</strong>
              <span>{gran === 'day' && step === 'day' ? p.name : `${p.name}, ${agg === 'sum' ? 'total' : 'average'}`} <b>{cur.v === null ? 'No entry' : fmt(cur.v)}</b></span>
              {gran !== 'day' || step === 'week' ? (step === 'day' ? <span>Days recorded <b>{cur.n}/{cur.size}</b></span> : null) : null}
              {roll && roll[at!] != null ? <span>7-day average <b>{fmt(roll[at!]!)}</b></span> : null}
              {cur.t != null ? <span>{p.targetName ?? 'Target'} <b>{fmt(cur.t)}</b></span> : null}
              {showCmp ? <span>Period before <b>{cur.pv == null ? 'No entry' : fmt(cur.pv)}</b></span> : null}
              {inMark(at!) ? <span className="muted">{p.mark!.label}</span> : null}
            </div>
          ) : null}
        </div>
      )}
      {has ? (
        <div className="legend serieslegend" aria-hidden="true">
          <span><i className={p.kind === 'bar' ? 'lgbar' : 'lgline'} />{roll ? `${p.name}, each day` : p.name}</span>
          {roll ? <span><i className="lgline thick" />7-day average</span> : null}
          {b.some((x) => x.t != null) ? <span><i className="lgdash" />{p.targetName ?? 'Target'}</span> : null}
          {showCmp ? <span><i className={p.kind === 'bar' ? 'lgprev' : 'lgprevline'} />Period before</span> : null}
          {p.kind === 'bar' && b.some((x) => x.v === null) ? <span><i className="lgnone" />No entry</span> : null}
          {marked.length ? <span><i className="lgmark" />{p.mark!.label}</span> : null}
        </div>
      ) : null}
      {has ? (
        <details className="tableview">
          <summary>Show as a table</summary>
          <div className="scroll">
            <table>
              <thead><tr>
                <th scope="col">{gran === 'day' && step === 'day' ? 'Date' : gran === 'month' ? 'Month' : 'Week of'}</th>
                <th scope="col" className="num">{p.name}{p.unit ? ` (${p.unit})` : ''}</th>
                {step === 'day' && gran !== 'day' ? <th scope="col" className="num">Days</th> : null}
                {roll ? <th scope="col" className="num">7-day average</th> : null}
                {b.some((x) => x.t != null) ? <th scope="col" className="num">{p.targetName ?? 'Target'}</th> : null}
                {showCmp ? <th scope="col" className="num">Period before</th> : null}
              </tr></thead>
              <tbody>{b.map((pt, i) => ({ pt, i })).reverse().map(({ pt, i }) => (
                <tr key={pt.k}>
                  <td>{gran === 'day' && step === 'day' ? dLong(pt.k) : gran === 'month' ? mLabel(pt.k) : dShort(pt.from)}</td>
                  <td className="num">{pt.v === null ? '–' : pt.v.toLocaleString('en-GB', { maximumFractionDigits: p.dp })}</td>
                  {step === 'day' && gran !== 'day' ? <td className="num">{pt.n}/{pt.size}</td> : null}
                  {roll ? <td className="num">{roll[i] == null ? '–' : roll[i]!.toLocaleString('en-GB', { maximumFractionDigits: p.dp })}</td> : null}
                  {b.some((x) => x.t != null) ? <td className="num">{pt.t == null ? '–' : pt.t.toLocaleString('en-GB', { maximumFractionDigits: p.dp })}</td> : null}
                  {showCmp ? <td className="num">{pt.pv == null ? '–' : pt.pv.toLocaleString('en-GB', { maximumFractionDigits: p.dp })}</td> : null}
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      ) : null}
    </div>
  )
}

