// Coach dashboard numbers. Pure functions over rows the coach can already read,
// so the arithmetic is testable without a database. Every rate keeps its
// denominator: a week with no active clients is "no data", never 0%.
import { addDays } from '../domain/dates.ts'

export type ClientRow = { id: string; created_on: string; archived_on: string | null }
export type Week = {
  start: string
  active: number
  checkins: number
  checkinRate: number | null
  loggedDays: number
  loggingRate: number | null
  workouts: number
}

// Was this client active at the end of the given day?
export const activeOn = (c: ClientRow, day: string) => c.created_on <= day && (c.archived_on === null || c.archived_on > day)

// `starts` are Monday dates, oldest first. Check-ins are filed against the week they describe.
export function weeklySeries(
  starts: string[],
  clients: ClientRow[],
  checkins: { client_id: string; week_start: string }[],
  entries: { client_id: string; local_date: string }[],
  workouts: { local_date: string }[],
): Week[] {
  return starts.map((start) => {
    const end = addDays(start, 6)
    const active = clients.filter((c) => activeOn(c, end))
    const ids = new Set(active.map((c) => c.id))
    const done = new Set(checkins.filter((k) => k.week_start === start && ids.has(k.client_id)).map((k) => k.client_id)).size
    const days = new Set(entries.filter((e) => e.local_date >= start && e.local_date <= end && ids.has(e.client_id)).map((e) => `${e.client_id}|${e.local_date}`)).size
    return {
      start,
      active: active.length,
      checkins: done,
      checkinRate: active.length ? done / active.length : null,
      loggedDays: days,
      loggingRate: active.length ? days / (active.length * 7) : null,
      workouts: workouts.filter((w) => w.local_date >= start && w.local_date <= end).length,
    }
  })
}

// The Monday dates of the `n` weeks ending with the week that starts on `last`.
export const weekStarts = (last: string, n: number) => Array.from({ length: n }, (_, i) => addDays(last, (i - n + 1) * 7))

// Change between two values. Rates compare in percentage points; counts compare as counts.
export function change(now: number | null, before: number | null): number | null {
  if (now === null || before === null) return null
  return now - before
}

export function greeting(at: Date, timeZone: string): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(at))
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export const pct = (r: number | null) => (r === null ? '–' : `${Math.round(r * 100)}%`)
