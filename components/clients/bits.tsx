import { addDays } from '@/lib/domain/dates'
import { fromKg, weightUnit, type Units } from '@/lib/domain/units'
import type { DirRow } from '@/lib/app/directory'

export const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')
export const short = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const dayShort = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export const signedWeight = (kg: number, units: Units) => {
  const v = fromKg(kg, units)
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1)} ${weightUnit(units)}`
}

// "How long ago", in whole days, from a local date.
export function since(d: string | null, today: string): string {
  if (!d) return 'Never'
  if (d === today) return 'Today'
  if (d === addDays(today, -1)) return 'Yesterday'
  const n = Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(d + 'T12:00:00Z')) / 86400000)
  return n < 7 ? `${n} days ago` : short(d)
}

export function NextCheckin({ next }: { next: DirRow['next'] }) {
  if (!next) return <span className="muted">–</span>
  if (next.kind === 'due') return <span className="late" title={`The check-in for the week of ${short(next.week)} hasn’t arrived`}>Due now</span>
  if (next.kind === 'skip') return <span title={`Asked to skip the week of ${short(next.week)}`}>Skip requested</span>
  return <span title={`For the week of ${short(next.week)}`}>{dayShort(next.due)}</span>
}

// Days logged out of 7 as a thin bar and a figure.
export function Logged({ n }: { n: number }) {
  return <span className="logged"><span className="loggedbar" aria-hidden="true"><i style={{ width: `${(n / 7) * 100}%` }} /></span>{n}/7</span>
}

// Check-ins sent over the last full weeks with the coach.
export function Rate({ rate }: { rate: DirRow['rate'] }) {
  if (!rate.of) return <span className="muted" title="Not with you for a full week yet">–</span>
  return <span className="rate" title={`${rate.sent} of ${rate.of} weekly check-ins sent`}>{rate.sent}/{rate.of}</span>
}
