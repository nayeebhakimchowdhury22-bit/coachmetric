// CM15 habits: shared types and the week view. Plain module (no React), so pages and tests share it.
import { addDays, weekStart } from '../domain/dates.ts'

export type Kind = 'yesno' | 'number' | 'scale' | 'time'
export type Tier = 'foundation' | 'growth' | 'mastery'
export const TIERS: { k: Tier; label: string; hint: string }[] = [
  { k: 'foundation', label: 'Foundation', hint: 'Always open. The basics everything else builds on.' },
  { k: 'growth', label: 'Growth', hint: 'Opens when every Foundation habit reaches 75% over the last 30 days, and stays open after that.' },
  { k: 'mastery', label: 'Mastery', hint: 'Opens with Growth: when every Foundation habit reaches 75% over the last 30 days. Stays open after that.' },
]
export type Rule = { kind: Kind; lo: number | null; hi: number | null; per_week: number | null; unit: string | null }
export type Entry = { local_date: string; value: number }
export type Pause = { starts_on: string; ends_on: string | null }

export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export const toMinutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h! * 60 + m! }

export function success(r: Rule, v: number | null | undefined): boolean {
  if (v === null || v === undefined) return false
  if (r.kind === 'yesno') return v === 1
  if (r.kind === 'time' && r.lo !== null && r.hi !== null && r.lo > r.hi) return v >= r.lo || v <= r.hi
  return (r.lo === null || v >= r.lo) && (r.hi === null || v <= r.hi)
}

export function ruleText(r: Rule): string {
  const u = r.unit ? ` ${r.unit}` : ''
  const when = r.per_week ? `${r.per_week} ${r.per_week === 1 ? 'day' : 'days'} a week` : 'every day'
  if (r.kind === 'yesno') return `Done, ${when}`
  if (r.kind === 'time') return `Between ${hhmm(r.lo ?? 0)} and ${hhmm(r.hi ?? 0)}, ${when}`
  const range = r.lo !== null && r.hi !== null ? `${r.lo} to ${r.hi}${u}` : r.lo !== null ? `At least ${r.lo}${u}` : `At most ${r.hi}${u}`
  return `${range}${r.kind === 'scale' ? ' (1 to 10)' : ''}, ${when}`
}

export const valueText = (r: Rule, v: number) => (r.kind === 'yesno' ? (v === 1 ? 'Yes' : 'No') : r.kind === 'time' ? hhmm(v) : `${v}${r.unit ? ' ' + r.unit : ''}`)

export type DayState = 'achieved' | 'below' | 'missing' | 'future' | 'paused' | 'locked' | 'outside'
export type Marker = { date: string; label: string; state: DayState; value: number | null }

// Seven labelled markers for the week containing `day`, plus a done/due figure.
// Daily: due = eligible days up to today. N a week: due = N, done capped at N.
export function week(day: string, today: string, a: { starts_on: string; ends_on: string | null; locked: boolean }, r: Rule, entries: Entry[], pauses: Pause[]) {
  const mon = weekStart(day)
  const byDate = new Map(entries.map((e) => [e.local_date, Number(e.value)]))
  const paused = (d: string) => pauses.some((p) => d >= p.starts_on && (p.ends_on === null || d <= p.ends_on))
  const markers: Marker[] = []
  for (let i = 0; i < 7; i++) {
    const d = addDays(mon, i)
    const v = byDate.get(d) ?? null
    let state: DayState
    if (d < a.starts_on || (a.ends_on && d > a.ends_on)) state = 'outside'
    else if (paused(d)) state = 'paused'
    else if (d > today) state = 'future'
    else if (a.locked) state = 'locked'
    else if (v === null) state = 'missing'
    else state = success(r, v) ? 'achieved' : 'below'
    markers.push({ date: d, label: ['M', 'T', 'W', 'T', 'F', 'S', 'S'][i]!, state, value: v })
  }
  const done = markers.filter((m) => m.state === 'achieved').length
  const due = r.per_week ?? markers.filter((m) => m.date <= today && ['achieved', 'below', 'missing'].includes(m.state)).length
  return { markers, done: r.per_week ? Math.min(done, r.per_week) : done, due }
}

export const STATE_TEXT: Record<DayState, string> = {
  achieved: 'achieved', below: 'below target', missing: 'not logged', future: 'still to come', paused: 'paused', locked: 'locked', outside: 'not assigned',
}
