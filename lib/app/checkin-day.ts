// The day of the week a client's weekly check-in is due, chosen by the coach (1 = Monday ... 7 = Sunday).
// A check-in covers a full Monday to Sunday week and is due on the first check-in day on or after the Sunday
// that ends it: Sunday clients on the last day of the week itself, Monday clients the day after, and so on.
// Same rule as app.checkin_due and app.latest_checkin_week in the database.
import { addDays, weekStart } from '../domain/dates.ts'

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export const DEFAULT_DAY = 1
export const dayName = (day: number) => DAY_NAMES[day - 1] ?? DAY_NAMES[0]

// When the check-in for the week starting on Monday `week` is due.
export const dueDate = (week: string, day: number) => addDays(week, 6 + (day % 7))

// The latest week a client can send a check-in for today. It opens on the Monday after the week, or on the
// Sunday itself for Sunday clients.
export function openWeek(today: string, day: number): string {
  const monday = weekStart(today)
  return day === 7 && addDays(monday, 6) === today ? monday : addDays(monday, -7)
}

// A client owes a check-in for a week only if they had joined by the Sunday that ends it. Same rule as the reminder
// emails, the coach's "Not in yet" list and the calendar.
export const joinedBy = (joined: string, week: string) => joined <= addDays(week, 6)

// Where a client's check-in stands today. `settled` says whether a week was sent or agreed as a skip.
// Before the check-in day comes round, the open check-in is still upcoming, not due.
export function checkinState(today: string, day: number, joined: string, settled: (week: string) => boolean): { due: boolean; week: string; on: string } {
  const open = openWeek(today, day)
  const week = joined <= open && !settled(open) ? open : addDays(open, 7)
  const on = dueDate(week, day)
  return { due: week === open && on <= today, week, on }
}
