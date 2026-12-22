'use client'
import Link from 'next/link'
import type { StripDay } from '@/lib/app/daily-strip'
import { Icon } from '@/components/Icon'
import { useDayCounts } from './DayCounts'

const wd = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
const dn = (d: string) => new Date(d + 'T12:00:00Z').getUTCDate()
const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

// The last seven days as big tap targets, the chosen day filled. On a phone a tick means everything was logged, a
// short bar how much was, and an empty track that nothing was. A day being filled in below updates as it is saved.
export function DayPicker({ base, days, selected, today }: { base: string; days: StripDay[]; selected: string; today: string }) {
  const { counts } = useDayCounts()
  return (
    <nav className="daypick" aria-label="Last 7 days">
      {days.map((day) => {
        const logged = counts[day.d] ?? day.logged
        const state = logged === 0 ? 'none' : day.of > 0 && logged >= day.of ? 'all' : 'some'
        const what = state === 'all' ? 'everything logged' : state === 'some' ? `${logged} of ${day.of} logged` : 'nothing logged'
        return (
          <Link key={day.d} href={day.d === today ? `${base}#daily` : `${base}?date=${day.d}#daily`} className={`dp ${state}`}
            aria-current={day.d === selected ? 'date' : undefined}>
            <span className="dpw dk-only">{day.d === today ? 'Today' : wd(day.d)}</span>
            <span className="dpw ph-only" aria-hidden="true">{wd(day.d)[0]}</span>
            <span className="dpn">{dn(day.d)}</span>
            <span className="dpdot dk-only" aria-hidden="true" />
            <span className="dpmark ph-only" aria-hidden="true">{state === 'all' ? <Icon name="tick" size={16} /> : <i style={{ width: `${day.of ? (logged / day.of) * 100 : 0}%` }} />}</span>
            <span className="sr">, {long(day.d)}{day.d === today ? ' (today)' : ''}, {what}</span>
          </Link>
        )
      })}
    </nav>
  )
}
