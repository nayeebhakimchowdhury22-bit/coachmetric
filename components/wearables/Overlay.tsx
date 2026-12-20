'use client'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

export type OverlaySeries = { key: string; label: string; unit: string; dp: number; v: (number | null)[] }
export type OverlayPair = { key: string; label: string; a: string; b: string; note: string }

const dShort = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

// Two measures on one time axis, each with its own scale (left and right). For looking at whether they move
// together, never for claiming one causes the other: the caption says so under every pair.
export function Overlay({ dates, series, pairs }: { dates: string[]; series: OverlaySeries[]; pairs: OverlayPair[] }) {
  const usable = pairs.filter((p) => series.some((s) => s.key === p.a && s.v.some((v) => v !== null)) && series.some((s) => s.key === p.b && s.v.some((v) => v !== null)))
  const [pick, setPick] = useState(usable[0]?.key ?? '')
  const [at, setAt] = useState<number | null>(null)
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(640)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e!.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const pair = usable.find((p) => p.key === pick) ?? usable[0]
  const a = series.find((s) => s.key === pair?.a), b = series.find((s) => s.key === pair?.b)
  const H = W < 480 ? 180 : 220, m = { l: 52, r: 48, t: 10, b: 24 }, iw = W - m.l - m.r, ih = H - m.t - m.b
  const scale = (s?: OverlaySeries) => {
    const vs = (s?.v ?? []).filter((v): v is number => v !== null)
    if (!vs.length) return { lo: 0, hi: 1 }
    let lo = Math.min(...vs), hi = Math.max(...vs)
    if (lo === hi) { lo -= 1; hi += 1 }
    const pad = (hi - lo) * 0.08
    return { lo: lo - pad, hi: hi + pad }
  }
  const sa = useMemo(() => scale(a), [a]), sb = useMemo(() => scale(b), [b])
  const n = dates.length
  const x = (i: number) => m.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw)
  const y = (v: number, s: { lo: number; hi: number }) => m.t + ih - ((v - s.lo) / (s.hi - s.lo)) * ih
  const path = (s: OverlaySeries | undefined, sc: { lo: number; hi: number }) => {
    if (!s) return ''
    let d = '', pen = false
    s.v.forEach((v, i) => { if (v === null) { pen = false; return } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v, sc).toFixed(1)}`; pen = true })
    return d
  }
  const fmt = (s: OverlaySeries | undefined, v: number | null | undefined) => (s && v !== null && v !== undefined ? `${v.toLocaleString('en-GB', { maximumFractionDigits: s.dp })}${s.unit ? ` ${s.unit}` : ''}` : 'no reading')
  if (!pair || !a || !b) return <p className="muted small">Not enough shared readings yet to compare two measures over this period.</p>
  const tick = (s: { lo: number; hi: number }, f: number, dp: number) => (s.lo + (s.hi - s.lo) * f).toLocaleString('en-GB', { maximumFractionDigits: dp, minimumFractionDigits: dp })
  return (
    <div className="overlay" ref={box}>
      <div className="ctl">
        <label htmlFor={`${id}-p`} className="sr">Compare</label>
        <select id={`${id}-p`} value={pair.key} onChange={(e) => { setPick(e.target.value); setAt(null) }}>
          {usable.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <span className="slegend"><span style={{ ['--c' as string]: 'var(--s1)' }}>{a.label} (left)</span><span style={{ ['--c' as string]: 'var(--s2)' }}>{b.label} (right)</span></span>
      </div>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${a.label} and ${b.label}, ${dShort(dates[0]!)} to ${dShort(dates[n - 1]!)}`}
        tabIndex={0} onKeyDown={(e) => { if (e.key === 'ArrowRight') setAt((i) => Math.min(n - 1, (i ?? -1) + 1)); if (e.key === 'ArrowLeft') setAt((i) => Math.max(0, (i ?? n) - 1)) }}
        onPointerMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setAt(Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / iw) * (n - 1))))) }}
        onPointerLeave={() => setAt(null)}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={m.l} x2={W - m.r} y1={m.t + ih - f * ih} y2={m.t + ih - f * ih} stroke="var(--line)" strokeWidth="1" />
            <text x={m.l - 6} y={m.t + ih - f * ih + 4} textAnchor="end" fontSize="11" fill="var(--s1)">{tick(sa, f, a.dp)}</text>
            <text x={W - m.r + 6} y={m.t + ih - f * ih + 4} fontSize="11" fill="var(--s2)">{tick(sb, f, b.dp)}</text>
          </g>
        ))}
        <text x={m.l} y={H - 6} fontSize="11" fill="var(--muted)">{dShort(dates[0]!)}</text>
        <text x={W - m.r} y={H - 6} fontSize="11" fill="var(--muted)" textAnchor="end">{dShort(dates[n - 1]!)}</text>
        <path d={path(a, sa)} fill="none" stroke="var(--s1)" strokeWidth="2" strokeLinejoin="round" />
        <path d={path(b, sb)} fill="none" stroke="var(--s2)" strokeWidth="2" strokeLinejoin="round" strokeDasharray="5 3" />
        {at !== null ? <line x1={x(at)} x2={x(at)} y1={m.t} y2={m.t + ih} stroke="var(--muted)" strokeWidth="1" /> : null}
      </svg>
      <p className="small" aria-live="polite">{at !== null ? `${dShort(dates[at]!)}: ${a.label} ${fmt(a, a.v[at])}, ${b.label} ${fmt(b, b.v[at])}` : 'Hover, tap or use the arrow keys to read each day.'}</p>
      <p className="small muted">{pair.note} Two lines moving together does not show that one causes the other.</p>
    </div>
  )
}
