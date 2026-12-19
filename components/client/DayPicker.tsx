import Link from 'next/link'
import type { StripDay } from '@/lib/app/daily-strip'

const wd = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
const dn = (d: string) => new Date(d + 'T12:00:00Z').getUTCDate()
const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

// The last seven days as big tap targets. A ring shows how much of each day is logged; the chosen day is filled.
export function DayPicker({ base, days, selected, today }: { base: string; days: StripDay[]; selected: string; today: string }) {
  return (
    <nav className="daypick" aria-label="Last 7 days">
      {days.map((x) => {
        const what = x.state === 'all' ? 'everything logged' : x.state === 'some' ? `${x.logged} of ${x.of} logged` : 'nothing logged'
        return (
          <Link key={x.d} href={x.d === today ? `${base}#daily` : `${base}?date=${x.d}#daily`} className={`dp ${x.state}`}
            aria-current={x.d === selected ? 'date' : undefined} aria-label={`${x.d === today ? 'Today' : long(x.d)}, ${what}`}>
            <span className="dpw">{x.d === today ? 'Today' : wd(x.d)}</span>
            <span className="dpn">{dn(x.d)}</span>
            <span className="dpdot" aria-hidden="true" />
          </Link>
        )
      })}
    </nav>
  )
}
