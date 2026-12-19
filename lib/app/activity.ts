// Per-day logging activity for one client: how many metrics they recorded and whether they logged a
// workout. Pure, so the calendar heatmap and the preview strip share one tested rule.
import { addDays } from '../domain/dates.ts'

export type DayCell = { d: string; metrics: number; workout: boolean; state: 'before' | 'future' | 'day' }
export type Level = 0 | 1 | 2 | 3

export function dayActivity(i: { from: string; to: string; today: string; joined: string; obs: { local_date: string; metric_key: string }[]; workouts: { local_date: string }[] }): DayCell[] {
  const keys = new Map<string, Set<string>>()
  for (const o of i.obs) {
    if (!keys.has(o.local_date)) keys.set(o.local_date, new Set())
    keys.get(o.local_date)!.add(o.metric_key)
  }
  const wk = new Set(i.workouts.map((w) => w.local_date))
  const out: DayCell[] = []
  for (let d = i.from; d <= i.to; d = addDays(d, 1)) {
    out.push({ d, metrics: keys.get(d)?.size ?? 0, workout: wk.has(d), state: d > i.today ? 'future' : d < i.joined ? 'before' : 'day' })
  }
  return out
}

// Shade steps: nothing logged, 1 thing, 2 to 3 things, 4 or more (a workout counts as one thing).
export function level(c: DayCell): Level {
  const n = c.metrics + (c.workout ? 1 : 0)
  return n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : 3
}

export function describe(c: DayCell): string {
  if (c.state === 'before') return 'Before coaching started'
  if (c.state === 'future') return 'Still to come'
  const parts = [c.metrics ? `${c.metrics} metric${c.metrics === 1 ? '' : 's'}` : '', c.workout ? 'a workout' : ''].filter(Boolean)
  return parts.length ? `Logged ${parts.join(' and ')}` : 'Nothing logged'
}

// Days logged out of days available (from joining, up to today) in the cells given.
export function loggedShare(cells: DayCell[]): { logged: number; days: number } {
  const days = cells.filter((c) => c.state === 'day')
  return { logged: days.filter((c) => level(c) > 0).length, days: days.length }
}
