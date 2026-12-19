import { describe, level, loggedShare, type DayCell } from '@/lib/app/activity'

const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const month = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
const initial = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'narrow', timeZone: 'UTC' })

// Logging calendar: one square a day, weeks as columns (Monday at the top). One hue, darker for more
// logged; days before coaching started and days still to come are outlined, never shaded as "nothing".
// Each square names its day on hover, and the same numbers are in the table underneath.
export function DayGrid({ cells, label }: { cells: DayCell[]; label: string }) {
  const weeks: DayCell[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  const share = loggedShare(cells)
  return (
    <div className="daygridwrap">
      <div className="dgscroll"><div className="daygrid" role="img" aria-label={`${label}: something logged on ${share.logged} of ${share.days} days. The table below lists each week.`}>
        <span className="dgmonths" aria-hidden="true">{weeks.map((w, i) => {
          // A month is named over its first week, unless the next month starts within two weeks (labels would touch).
          const first = i === 0 || month(w[0]!.d) !== month(weeks[i - 1]![0]!.d)
          const soon = weeks.slice(i + 1, i + 3).some((x) => month(x[0]!.d) !== month(w[0]!.d))
          return <span key={w[0]!.d}>{first && !(i === 0 && soon) ? month(w[0]!.d) : ''}</span>
        })}</span>
        <span className="dgdays" aria-hidden="true"><span>Mon</span><span /><span>Wed</span><span /><span>Fri</span><span /><span /></span>
        <span className="dgcells">{cells.map((c) => (
          <span key={c.d} className={`dg ${c.state === 'day' ? `l${level(c)}` : c.state}`} title={`${long(c.d)}: ${describe(c)}`} />
        ))}</span>
      </div></div>
      <div className="dglegend small muted" aria-hidden="true">
        <span>Nothing</span><span className="dg l0" /><span className="dg l1" /><span className="dg l2" /><span className="dg l3" /><span>4 or more things</span>
        <span className="dg before" /><span>Before coaching</span>
      </div>
      <details className="tableview">
        <summary>Show as a table</summary>
        <div className="scroll">
          <table>
            <thead><tr><th scope="col">Week of</th><th scope="col" className="num">Days with something logged</th><th scope="col" className="num">Workouts</th></tr></thead>
            <tbody>{[...weeks].reverse().map((w) => {
              const s = loggedShare(w)
              return <tr key={w[0]!.d}><td>{long(w[0]!.d)}</td><td className="num">{s.days ? `${s.logged}/${s.days}` : '–'}</td><td className="num">{w.filter((c) => c.workout).length}</td></tr>
            })}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

// The last 14 days as one row, for previews.
export function DayStrip({ cells }: { cells: DayCell[] }) {
  const share = loggedShare(cells)
  return (
    <div className="daystrip" role="img" aria-label={`Last ${cells.length} days: something logged on ${share.logged} of ${share.days} days`}>
      {cells.map((c) => (
        <span key={c.d} className="dsday" title={`${long(c.d)}: ${describe(c)}`}>
          <span className={`dg ${c.state === 'day' ? `l${level(c)}` : c.state}`} />
          <span className="dsl" aria-hidden="true">{initial(c.d)}</span>
        </span>
      ))}
    </div>
  )
}
