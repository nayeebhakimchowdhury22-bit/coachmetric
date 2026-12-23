// Which demo times are offered. Hours set by the founder (23 Dec 2026), UK time: Monday to Friday 10am to 8pm,
// Saturday 12pm to 6pm, in 15 minute slots. Each day offers a random 40% of them.
// The random pick is a keyed hash of the time itself, so it is the same for every visitor and every refresh:
// reloading the page never uncovers the rest. Booked times come out of the pick and are not replaced.
import { createHmac } from 'node:crypto'
import { MINUTES, UK, dateIn, timeIn } from './when.ts'

export const SHARE = 0.4
export const DAYS_AHEAD = 28
export const NOTICE_HOURS = 2 // nobody can book a demo that starts sooner than this
const HOURS: Record<number, [number, number]> = { 1: [10, 20], 2: [10, 20], 3: [10, 20], 4: [10, 20], 5: [10, 20], 6: [12, 18] }
const CLOSED = ['12-25', '12-26', '01-01'] // Christmas Day, Boxing Day, New Year's Day

// The moment a UK clock shows this time. UK time is UTC or an hour ahead, and changes at 1am, outside our hours.
function ukTime(date: string, minutes: number): Date {
  const utc = new Date(`${date}T00:00:00Z`).getTime() + minutes * 60_000
  const want = `${minutes >= 720 ? Math.floor(minutes / 60) % 12 || 12 : Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}${minutes < 720 ? 'am' : 'pm'}`
  const at = new Date(utc)
  return timeIn(at, UK) === want ? at : new Date(utc - 3_600_000)
}

export function daySlots(date: string): Date[] {
  const hours = HOURS[new Date(`${date}T12:00:00Z`).getUTCDay()]
  if (!hours || CLOSED.includes(date.slice(5))) return []
  const out: Date[] = []
  for (let m = hours[0] * 60; m + MINUTES <= hours[1] * 60; m += MINUTES) out.push(ukTime(date, m))
  return out
}

export function dayOffer(date: string, secret: string): Date[] {
  const all = daySlots(date)
  const rank = (d: Date) => createHmac('sha256', secret).update(`demo-slot:v1:${d.toISOString()}`).digest('hex')
  return all.map((d) => [rank(d), d] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .slice(0, Math.round(all.length * SHARE)).map(([, d]) => d).sort((a, b) => +a - +b)
}

export function openSlots(now: Date, secret: string, taken: Iterable<string>): string[] {
  const gone = new Set([...taken].map((t) => new Date(t).getTime()))
  const first = new Date(`${dateIn(now, UK)}T12:00:00Z`).getTime(), earliest = now.getTime() + NOTICE_HOURS * 3_600_000
  const out: string[] = []
  for (let i = 0; i < DAYS_AHEAD; i++)
    for (const s of dayOffer(new Date(first + i * 86_400_000).toISOString().slice(0, 10), secret))
      if (s.getTime() >= earliest && !gone.has(s.getTime())) out.push(s.toISOString())
  return out
}
