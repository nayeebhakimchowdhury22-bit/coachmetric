// A small trend line for a stat card. Server-rendered SVG, decorative: the card's
// number and change carry the meaning, and the full series is in the chart's table view.
export function Sparkline({ values, color = 'var(--em)', width = 112, height = 36 }: { values: (number | null)[]; color?: string; width?: number; height?: number }) {
  const nums = values.filter((v): v is number => v !== null)
  if (nums.length < 2) return <svg className="spark" width={width} height={height} aria-hidden="true" />
  const lo = Math.min(...nums), hi = Math.max(...nums)
  const span = hi - lo || 1
  const pad = 5
  const x = (i: number) => pad + (i * (width - pad * 2)) / (values.length - 1)
  const y = (v: number) => (hi === lo ? height / 2 : height - pad - ((v - lo) / span) * (height - pad * 2))
  const pts = values.map((v, i) => (v === null ? null : [x(i), y(v)] as const))
  let line = ''
  let pen = false
  for (const p of pts) {
    if (!p) { pen = false; continue }
    line += `${pen ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`
    pen = true
  }
  const known = pts.filter((p): p is readonly [number, number] => p !== null)
  const last = known[known.length - 1]!
  return (
    <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false" style={{ color }}>
      <path className="draw" pathLength={1} d={line} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r={2.5} fill="currentColor" />
    </svg>
  )
}
