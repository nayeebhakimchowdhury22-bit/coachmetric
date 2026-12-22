// CM21 calendar: turns planned sessions, workout logs and check-ins into dated items.
// Plain module (no React), so pages and tests share it. Dates are local ISO dates (YYYY-MM-DD).
import { addDays, weekStart } from '../domain/dates.ts'
import { DAY_NAMES, DEFAULT_DAY, dueDate } from './checkin-day.ts'

export type Planned = { rule_id: string; client_id: string; session_id: string; session_name: string; original_date: string; local_date: string; local_time: string; moved: boolean }
export type Logged = { id: string; client_id: string; session_id: string | null; local_date: string; session_name: string | null }
export type ClientRow = { id: string; name: string; joined: string; day?: number /* check-in day, 1 = Monday */ }
export type CheckinRow = { id: string; client_id: string; week_start: string }
export type SkipRow = { client_id: string; week_start: string }

export const DAYS: readonly string[] = DAY_NAMES

export type Kind = 'session' | 'workout' | 'checkin'
export type Status = 'done' | 'missed' | 'today' | 'upcoming' | 'logged' | 'submitted' | 'skipped' | 'due' | 'overdue' | 'expected'
export type Item = {
  key: string; kind: Kind; date: string; time: string | null; client_id: string; title: string; status: Status
  ref: string | null; note: string | null; move: { rule: string; on: string } | null
}

export const STATUS_TEXT: Record<Status, string> = {
  done: 'Done', missed: 'Not logged', today: 'Today', upcoming: 'Planned', logged: 'Logged', submitted: 'Sent', skipped: 'Skipped', due: 'Due', overdue: 'Overdue', expected: 'Coming up',
}
export const KIND_TEXT: Record<Kind, [string, string]> = { session: ['session', 'sessions'], workout: ['extra workout', 'extra workouts'], checkin: ['check-in', 'check-ins'] }

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

// Planned sessions are matched to logged workouts of the same session in the same week, earliest first,
// so a session done a day late still counts. Logs left over are shown as extra workouts.
export function sessionItems(planned: Planned[], logs: Logged[], today: string): Item[] {
  const used = new Set<string>()
  const out: Item[] = []
  const sorted = [...planned].sort((a, b) => (a.local_date + a.local_time).localeCompare(b.local_date + b.local_time))
  for (const p of sorted) {
    const wk = weekStart(p.local_date)
    const log = logs.filter((l) => !used.has(l.id) && l.client_id === p.client_id && l.session_id === p.session_id && weekStart(l.local_date) === wk)
      .sort((a, b) => a.local_date.localeCompare(b.local_date))[0]
    if (log) used.add(log.id)
    const status: Status = log ? 'done' : p.local_date < today ? 'missed' : p.local_date === today ? 'today' : 'upcoming'
    const notes = [p.moved ? `Moved from ${label(p.original_date)}` : null, log && log.local_date !== p.local_date ? `Done ${label(log.local_date)}` : null].filter(Boolean)
    out.push({
      key: `s:${p.rule_id}:${p.original_date}`, kind: 'session', date: p.local_date, time: p.local_time, client_id: p.client_id, title: p.session_name, status,
      ref: log?.id ?? null, note: notes.length ? notes.join(' · ') : null, move: !log && p.local_date >= today ? { rule: p.rule_id, on: p.original_date } : null,
    })
  }
  for (const l of logs) {
    if (used.has(l.id)) continue
    out.push({ key: `w:${l.id}`, kind: 'workout', date: l.local_date, time: null, client_id: l.client_id, title: l.session_name ?? 'Workout', status: 'logged', ref: l.id, note: null, move: null })
  }
  return out
}

// Each client's weekly check-in is due on their own check-in day (see checkin-day.ts). Only clients who had
// joined before the week it covers ended are expected to send one.
export function checkinItems(clients: ClientRow[], sent: CheckinRow[], skipped: SkipRow[], from: string, to: string, today: string): Item[] {
  const out: Item[] = []
  for (let week = addDays(weekStart(from), -14); week <= to; week = addDays(week, 7)) {
    for (const c of clients) {
      const m = dueDate(week, c.day ?? DEFAULT_DAY)
      if (m < from || m > to || c.joined > addDays(week, 6)) continue
      const s = sent.find((x) => x.client_id === c.id && x.week_start === week)
      const k = skipped.some((x) => x.client_id === c.id && x.week_start === week)
      const status: Status = s ? 'submitted' : k ? 'skipped' : m < today ? 'overdue' : m === today ? 'due' : 'expected'
      out.push({ key: `c:${c.id}:${week}`, kind: 'checkin', date: m, time: null, client_id: c.id, title: `Check-in for week of ${label(week)}`, status, ref: s?.id ?? null, note: null, move: null })
    }
  }
  return out
}

export const byTime = (a: Item, b: Item) => (a.date + (a.time ?? '99')).localeCompare(b.date + (b.time ?? '99')) || a.title.localeCompare(b.title)

// The six Monday-to-Sunday weeks shown for the month that contains `day`.
export function monthDays(day: string): string[] {
  const first = day.slice(0, 8) + '01'
  const start = weekStart(first)
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

export function weekDays(day: string): string[] {
  const start = weekStart(day)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

// "3 sessions, 2 check-ins" for a month cell or a phone agenda row.
export function summary(items: Item[]): string[] {
  return (['session', 'checkin', 'workout'] as Kind[]).flatMap((k) => {
    const n = items.filter((i) => i.kind === k).length
    return n ? [`${n} ${KIND_TEXT[k][n === 1 ? 0 : 1]}`] : []
  })
}
