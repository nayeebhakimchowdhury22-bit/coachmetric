'use client'
import { useEffect, useRef, useState } from 'react'

export type Point = { label: string; a: number | null; b: number | null }

// Two weekly rates on one 0–100% axis. Crosshair tooltip on hover or arrow keys;
// the same numbers are in the table underneath, so nothing depends on colour or a mouse.
export function AdherenceChart({ points, names }: { points: Point[]; names: [string, string] }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(640)
  const [at, setAt] = useState<number | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e!.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const h = w < 480 ? 200 : 250
  const m = { l: 40, r: 16, t: 12, b: 28 }
  const iw = w - m.l - m.r, ih = h - m.t - m.b
  const n = points.length
  const x = (i: number) => m.l + (n === 1 ? iw / 2 : (i * iw) / (n - 1))
  const y = (v: number) => m.t + ih - v * ih
  const path = (k: 'a' | 'b') => {
    let d = '', pen = false
    points.forEach((p, i) => {
      const v = p[k]
      if (v === null) { pen = false; return }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    })
    return d
  }
  const area = (k: 'a' | 'b') => {
    const idx = points.map((p, i) => (p[k] === null ? -1 : i)).filter((i) => i >= 0)
    if (idx.length < 2) return ''
    return `${path(k)}L${x(idx[idx.length - 1]!).toFixed(1)},${y(0)}L${x(idx[0]!).toFixed(1)},${y(0)}Z`
  }
  const pct = (v: number | null) => (v === null ? 'no clients' : `${Math.round(v * 100)}%`)
  const every = w < 480 ? Math.ceil(n / 4) : 1
  const pick = (clientX: number) => {
    const r = box.current!.getBoundingClientRect()
    const i = Math.round(((clientX - r.left - m.l) / iw) * (n - 1))
    setAt(Math.min(n - 1, Math.max(0, i)))
  }
  const p = at === null ? null : points[at]!
  const tipLeft = at === null ? 0 : Math.min(Math.max(x(at) - 80, 0), w - 196)

  return (
    <div className="chartbox" ref={box}>
      <ul className="legend" aria-hidden="true">
        <li><i style={{ background: 'var(--s1)' }} />{names[0]}</li>
        <li><i style={{ background: 'var(--s2)' }} />{names[1]}</li>
      </ul>
      <div style={{ position: 'relative' }}>
        <svg width={w} height={h} role="img" tabIndex={0}
          aria-label={`${names[0]} and ${names[1]} by week. Use the arrow keys to read each week, or open the table below.`}
          onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setAt((a) => Math.min(n - 1, (a ?? -1) + 1))
            else if (e.key === 'ArrowLeft') setAt((a) => Math.max(0, (a ?? n) - 1))
            else return
            e.preventDefault()
          }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
              <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tick">{t * 100}%</text>
            </g>
          ))}
          {points.map((pt, i) => ((i % every === 0 && n - 1 - i >= every) || i === n - 1 ? (
            <text key={pt.label} x={x(i)} y={h - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="tick">{pt.label}</text>
          ) : null))}
          <path d={area('a')} fill="var(--s1)" opacity={0.08} />
          <path className="draw" pathLength={1} d={path('a')} fill="none" stroke="var(--s1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <path className="draw late" pathLength={1} d={path('b')} fill="none" stroke="var(--s2)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {at !== null ? <line x1={x(at)} x2={x(at)} y1={m.t} y2={m.t + ih} stroke="var(--axis)" strokeWidth={1} /> : null}
          {(['a', 'b'] as const).map((k) => {
            const i = at ?? n - 1
            const v = points[i]?.[k]
            return v === null || v === undefined ? null : <circle key={k} cx={x(i)} cy={y(v)} r={4.5} fill={k === 'a' ? 'var(--s1)' : 'var(--s2)'} stroke="var(--card)" strokeWidth={2} />
          })}
        </svg>
        {p ? (
          <div className="tip" style={{ left: tipLeft }} aria-live="polite">
            <strong>Week of {p.label}</strong>
            <span><i style={{ background: 'var(--s1)' }} />{names[0]} <b>{pct(p.a)}</b></span>
            <span><i style={{ background: 'var(--s2)' }} />{names[1]} <b>{pct(p.b)}</b></span>
          </div>
        ) : null}
      </div>
      <details className="tableview">
        <summary>Show as a table</summary>
        <div className="scroll">
          <table>
            <thead><tr><th>Week of</th><th className="num">{names[0]}</th><th className="num">{names[1]}</th></tr></thead>
            <tbody>{points.map((pt) => <tr key={pt.label}><td>{pt.label}</td><td className="num">{pct(pt.a)}</td><td className="num">{pct(pt.b)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
