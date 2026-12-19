import Link from 'next/link'
import { Icon } from './Icon'
import { Sparkline } from './Sparkline'

export type Delta = { value: number | null; unit: 'pts' | 'count'; vs: string; goodWhenUp?: boolean }

// One figure in a KPI strip: what it is, the number, its date range, a trend and the change against a
// stated earlier period. Links to the list behind the number when there is one.
export function Kpi({ label, value, sub, trend, delta, href, current, define }: {
  label: string; value: string; sub: string; trend?: (number | null)[]; delta?: Delta; href?: string; current?: boolean; define?: string
}) {
  const d = delta?.value ?? null
  const shown = d === null ? null : delta!.unit === 'pts' ? Math.round(d * 100) : d
  const good = shown === null || shown === 0 ? 'flat' : (shown > 0) === (delta?.goodWhenUp ?? true) ? 'up' : 'down'
  const body = (
    <>
      <span className="stattop" title={define}>{label}</span>
      <span className="kpirow">
        <span className="statval">{value}</span>
        {trend && trend.filter((v) => v !== null).length > 1 ? <Sparkline values={trend} color="var(--brand)" width={88} height={28} /> : null}
      </span>
      <span className="statsub">
        {delta ? (shown === null ? <span className="delta flat">No earlier figure</span> : (
          <span className={`delta ${good}`}>
            {shown !== 0 ? <Icon name={shown > 0 ? 'arrowUp' : 'arrowDown'} size={12} /> : null}
            {shown > 0 ? '+' : ''}{shown}{delta.unit === 'pts' ? ' pts' : ''}<span className="muted"> {delta.vs}</span>
          </span>
        )) : null}
        <span>{sub}</span>
      </span>
    </>
  )
  return href
    ? <Link className="statcard card" href={href} aria-current={current ? 'true' : undefined}>{body}</Link>
    : <div className="statcard card">{body}</div>
}
