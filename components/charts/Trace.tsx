'use client'
import { useRef, useState } from 'react'

export type TracePoint = { label: string; value: number | null; text: string }

// A small line drawn the way the CoachMetric mark is: straight segments and one dot at the end. Every point is a
// record; a missing one is a gap, never a zero. `from` marks where the period in focus starts, so the time before it
// is quieter. Touch or hover reads out a point; the same values are in the list for screen readers.
export function Trace({ points, name, from = 0, height = 44, big = false }: { points: TracePoint[]; name: string; from?: number; height?: number; big?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<number | null>(null)
  const vals = points.flatMap((p) => (p.value === null ? [] : [p.value]))
  if (vals.length < 2) return null
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1
  const x = (i: number) => (points.length === 1 ? 50 : (i / (points.length - 1)) * 100)
  const y = (v: number) => (hi === lo ? 50 : 88 - ((v - lo) / span) * 76)
  // One path per unbroken run of entries, split where the focus period starts.
  const runs: { d: string; now: boolean }[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!
    if (a.value === null || b.value === null) continue
    runs.push({ d: `M${x(i - 1)} ${y(a.value)}L${x(i)} ${y(b.value)}`, now: i - 1 >= from })
  }
  const last = points.reduce((m, p, i) => (p.value === null ? m : i), 0)
  const shown = at ?? last
  const near = (clientX: number) => {
    const r = box.current!.getBoundingClientRect()
    const i = Math.round(((clientX - r.left) / r.width) * (points.length - 1))
    setAt(Math.max(0, Math.min(points.length - 1, i)))
  }
  const p = points[shown]!
  return (
    <figure className={`trace${big ? ' big' : ''}`}>
      <div ref={box} className="trace-plot" style={{ height }} aria-hidden="true"
        onPointerMove={(e) => near(e.clientX)} onPointerDown={(e) => near(e.clientX)} onPointerLeave={() => setAt(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">{runs.map((r, i) => <path key={i} d={r.d} className={r.now ? 'now' : undefined} vectorEffect="non-scaling-stroke" />)}</svg>
        {points.map((q, i) => (q.value !== null && (i === shown || (points[i - 1]?.value ?? null) === null && (points[i + 1]?.value ?? null) === null)
          ? <i key={i} className={i === shown ? 'dot' : 'lone'} style={{ left: `${x(i)}%`, top: `${y(q.value)}%` }} /> : null))}
      </div>
      <figcaption aria-hidden="true"><span>{p.label}</span> <b>{p.text}</b></figcaption>
      <ul className="sr" aria-label={name}>{points.map((q, i) => <li key={i}>{q.label}: {q.text}</li>)}</ul>
    </figure>
  )
}
