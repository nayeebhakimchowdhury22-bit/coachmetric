// The anatomy drawing as plain SVG, no state: used by the interactive map, the exercise page's small
// primary/secondary figure and the result thumbnails. Colours come from CSS (app/library.css) so both
// themes and the coach's brand work without changing the art.
import { ANATOMY, MIRROR, VIEWBOX, type FigureView } from '@/lib/app/anatomy'
import type { MuscleId, View } from '@/lib/app/muscles'

export type RegionState = 'on' | 'primary' | 'secondary' | 'hover' | undefined

type Props = {
  view: View
  state?: (m: MuscleId) => RegionState
  className?: string
  title?: string
  // Interactive maps pass these; static figures leave them out.
  regionProps?: (m: MuscleId) => React.SVGProps<SVGGElement>
  viewBox?: string
}

// Regions of one muscle, both sides, gathered into one group so a pair is always one target.
function groups(f: FigureView) {
  const by = new Map<MuscleId, { d: string; hit?: boolean }[]>()
  for (const r of f.regions) by.set(r.muscle, [...(by.get(r.muscle) ?? []), r])
  return [...by]
}

export function Figure({ view, state, className, title, regionProps, viewBox }: Props) {
  const f = ANATOMY[view]
  return (
    <svg viewBox={viewBox ?? VIEWBOX} className={`fig ${className ?? ''}`} role={regionProps ? 'group' : 'img'} aria-label={title ?? (view === 'front' ? 'Front of the body' : 'Back of the body')}>
      <g className="fig-body" aria-hidden="true">
        {f.silhouette.map((d, i) => <path key={i} d={d} />)}
        {f.silhouette.map((d, i) => <path key={`m${i}`} d={d} transform={MIRROR} />)}
        {f.centre.map((d, i) => <path key={`c${i}`} d={d} />)}
      </g>
      {groups(f).map(([m, parts]) => {
        const s = state?.(m)
        return (
          <g key={m} data-m={m} className={`fig-m${s ? ` is-${s}` : ''}`} {...regionProps?.(m)}>
            {parts.map((p, i) => (
              <g key={i}>
                <path d={p.d} />
                <path d={p.d} transform={MIRROR} />
                {p.hit && regionProps ? <><path className="fig-hit" d={p.d} /><path className="fig-hit" d={p.d} transform={MIRROR} /></> : null}
              </g>
            ))}
          </g>
        )
      })}
      <g className="fig-lines" aria-hidden="true">
        {f.lines.map((d, i) => <path key={i} d={d} />)}
        {f.lines.map((d, i) => <path key={`m${i}`} d={d} transform={MIRROR} />)}
        {f.centreLines.map((d, i) => <path key={`c${i}`} d={d} />)}
      </g>
    </svg>
  )
}

// Thumbnail for a result row: the side where the primary target is drawn, primary in emerald, secondary lighter.
// Cropped to the half of the body that holds the muscle, so the highlight reads at thumbnail size.
export function MiniFigure({ primary, secondary, view }: { primary: MuscleId | null; secondary: MuscleId[]; view: View }) {
  const focus = primary ?? secondary[0]
  const y = focus ? ANATOMY[view].anchors[focus]?.[1] ?? 200 : 200
  const top = y < 250 ? 20 : 230
  return <Figure view={view} className="fig-mini" viewBox={`0 ${top} 240 280`} state={(m) => (m === primary ? 'primary' : secondary.includes(m) ? 'secondary' : undefined)} />
}
