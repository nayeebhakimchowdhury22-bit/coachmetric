import { PROVIDER, isProvider } from '@/lib/wearables/catalogue'
import type { WeekFigure } from '@/lib/wearables/analytics'

// A week's device figures against the week before: value, change, days recorded and where it came from.
export function WeekFigures({ figs }: { figs: WeekFigure[] }) {
  const fmt = (v: number | null, f: (typeof figs)[number]) => (v === null ? '–' : `${v.toLocaleString('en-GB', { maximumFractionDigits: f.dp })}${f.unit === '%' ? '%' : f.unit ? ` ${f.unit}` : ''}`)
  return (
    <div className="wweek">
      {figs.map((f) => (
        <div key={f.key}>
          <span className="small muted">{f.label}</span>
          <b>{fmt(f.now, f)}</b>
          <span className={`chg ${f.trend ?? ''}`}>
            {f.abs === null ? 'No comparison' : f.trend === 'flat' ? 'About the same' : `${f.abs > 0 ? '+' : '−'}${fmt(Math.abs(f.abs), f)}${f.pct !== null ? ` (${f.pct > 0 ? '+' : ''}${f.pct}%)` : ''} on the week before`}
          </span>
          <span className="small muted"> · {f.have}/{f.of} days{f.of === 7 && f.have < 5 ? ', incomplete' : ''}{f.source ? ` · ${f.source.split(', ').map((s) => (isProvider(s) ? PROVIDER[s].label : 'entered')).join(', ')}` : ''}</span>
          {f.note ? <span className="small muted" style={{ display: 'block' }}>{f.note}</span> : null}
        </div>
      ))}
    </div>
  )
}
