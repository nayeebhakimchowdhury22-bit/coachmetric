'use client'
import { useCallback, useState } from 'react'
import Link from 'next/link'
import { Icon } from '@/components/Icon'
import { addDays, weekStart } from '@/lib/domain/dates'
import { Sheet } from './Sheet'

const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' })

// The date beside the page title opens this: the days that can still be filled in, one step back or forward, and
// a way straight back to today. Days outside that range are shown but can't be chosen.
export function DateSheet({ base, selected, today, earliest, label }: { base: string; selected: string; today: string; earliest: string; label: string }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const back = useCallback(() => document.getElementById('date-open'), [])
  const href = (d: string) => (d === today ? base : `${base}?date=${d}`)
  const days: string[] = []
  for (let d = weekStart(earliest); d <= addDays(weekStart(today), 6); d = addDays(d, 1)) days.push(d)
  const step = (d: string, text: string, icon: 'arrowLeft' | 'arrowRight') => {
    const inner = icon === 'arrowLeft' ? <><Icon name={icon} size={18} /> {text}</> : <>{text} <Icon name={icon} size={18} /></>
    return d >= earliest && d <= today ? <Link className="btn secondary" href={href(d)} onClick={close}>{inner}</Link> : <span className="btn secondary off" aria-hidden="true">{inner}</span>
  }
  return (
    <>
      <button type="button" id="date-open" className="datebtn" aria-haspopup="dialog" onClick={() => setOpen(true)}><span className="sr">Change day, </span>{label} <Icon name="chevronDown" size={18} /></button>
      <Sheet open={open} onClose={close} returnTo={back} title="Choose a day" sub="You can fill in or fix the last 30 days."
        foot={selected === today ? undefined : <Link className="btn csheet-save" href={base} onClick={close}>Back to today</Link>}>
        <div className="dcal-step">{step(addDays(selected, -1), 'Previous day', 'arrowLeft')}{step(addDays(selected, 1), 'Next day', 'arrowRight')}</div>
        <div className="dcal" role="group" aria-label={`${f(earliest, { day: 'numeric', month: 'long' })} to ${f(today, { day: 'numeric', month: 'long' })}`}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span key={i} className="dcal-w" aria-hidden="true">{x}</span>)}
          {days.map((d, i) => {
            const text = <>{f(d, { day: 'numeric' })}{i === 0 || d.endsWith('-01') ? <small aria-hidden="true">{f(d, { month: 'short' })}</small> : null}</>
            return d < earliest || d > today ? <span key={d} className="dcal-d off" aria-hidden="true">{text}</span> : (
              <Link key={d} href={href(d)} onClick={close} className={`dcal-d${d === today ? ' today' : ''}`} aria-current={d === selected ? 'date' : undefined}
                aria-label={`${f(d, { weekday: 'long', day: 'numeric', month: 'long' })}${d === today ? ', today' : ''}`}>{text}</Link>
            )
          })}
        </div>
      </Sheet>
    </>
  )
}
