// Programmes that change week by week. Pure helpers shared by the templates, the plan builder, the client's
// workout page and the coach's review, so all of them agree on which prescription applies on which date.
import { addDays } from '../domain/dates.ts'

export type Unit = 'reps' | 'seconds'
export type Mode = 'strength' | 'control' | 'hold' | 'cardio' | 'mobility'
export type Phase = 'learn' | 'build' | 'reset' | 'review'
export const PHASES: Phase[] = ['learn', 'build', 'reset', 'review']
export const PHASE_LABEL: Record<Phase, string> = { learn: 'Learn', build: 'Build', reset: 'Reset', review: 'Review' }
export const MODES: Mode[] = ['strength', 'control', 'hold', 'cardio', 'mobility']
export const MODE_LABEL: Record<Mode, string> = { strength: 'Strength', control: 'Control', hold: 'Hold', cardio: 'Cardio', mobility: 'Mobility' }
export const MAX_SECONDS = 7200

// One weekly prescription, exactly as stored: each is final, never a change on top of another.
export type RxRow = { sets: number; low: number; high: number; rest: number | null; effort: number | null }
// A schedule as the builder and the database function see it. session and rx count from 1.
export type PlanWeek = { phase: Phase; days: { day: number; session: number; rx: number }[] }
export type Plan = { weeks: PlanWeek[] | null; progression: string | null; template_key: string | null; template_version: number | null }
// A schedule row as stored.
export type DayRow = { week: number; day: number; phase: Phase; session_id: string; rx: number }

// ---------- amounts ----------
export const isMinutes = (unit: Unit | undefined, low: number) => unit === 'seconds' && low >= 120
const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`)
const mins = (s: number) => Math.round((s / 60) * 10) / 10
// "8–10", "20–40 s", "15 min", with "each side" when it applies.
export function amountText(low: number, high: number, unit: Unit = 'reps', perSide = false): string {
  const n = isMinutes(unit, low) ? `${range(mins(low), mins(high))} min` : unit === 'seconds' ? `${range(low, high)} s` : range(low, high)
  return perSide ? `${n} each side` : n
}
export const secondsText = (s: number) => (s >= 120 ? `${mins(s)} min` : `${s} s`)

// ---------- dates ----------
// Week 1 starts on the assignment's start date. After the last week the client stays on the last week.
export function weekOn(starts: string, date: string, weeks: number): { week: number; state: 'before' | 'during' | 'after' } {
  const n = Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${starts}T00:00:00Z`)) / 604800000) + 1
  return n < 1 ? { week: 1, state: 'before' } : n > weeks ? { week: weeks, state: 'after' } : { week: n, state: 'during' }
}
export const dateOf = (starts: string, week: number, day: number) => addDays(starts, 7 * (week - 1) + day - 1)
export const endOf = (starts: string, weeks: number) => addDays(starts, 7 * weeks - 1)

// The prescription a session uses in a week. A session not scheduled that week keeps its latest earlier one.
export function rxNumber(days: DayRow[], sessionId: string, week: number): number {
  const mine = days.filter((d) => d.session_id === sessionId).sort((a, b) => a.week - b.week)
  return ([...mine].reverse().find((d) => d.week <= week) ?? mine[0])?.rx ?? 1
}

// The same for a real date: a session planned for that day counts as the week it was planned in, so one moved over
// a weekend keeps its own numbers. 0 means the programme has no schedule (its usual numbers apply).
export function rxNumberOn(days: DayRow[], sessionId: string, starts: string, weeks: number | null | undefined, today: string, plannedFor?: string | null): number {
  return weeks ? rxNumber(days, sessionId, weekOn(starts, plannedFor ?? today, weeks).week) : 0
}

type Row = { sets: number; rep_low: number; rep_high: number; rest_seconds: number | null; effort_kind: string | null; effort: number | string | null; rx?: unknown }
export const asRx = (v: unknown): RxRow[] | null => (Array.isArray(v) && v.length ? (v as RxRow[]) : null)
// The same exercise row with that week's numbers in place of its usual ones.
export function applyRx<T extends Row>(row: T, n: number): T {
  const r = asRx(row.rx)?.[n - 1]
  if (!r) return row
  return { ...row, sets: r.sets, rep_low: r.low, rep_high: r.high, rest_seconds: r.rest, effort: r.effort, effort_kind: r.effort === null ? null : row.effort_kind ?? 'rir' }
}

// ---------- describing a schedule ----------
// Which weeks use each prescription of a session: [[1], [2, 3, 5], [4]].
export function weeksByRx(weeks: PlanWeek[], session: number, count: number): number[][] {
  return Array.from({ length: count }, (_, i) => weeks.flatMap((w, k) => (w.days.some((d) => d.session === session && d.rx === i + 1) ? [k + 1] : [])))
}
export function weeksText(list: number[]): string {
  if (!list.length) return 'Not scheduled'
  const runs: number[][] = []
  for (const n of list) { const r = runs[runs.length - 1]; if (r && n === r[r.length - 1]! + 1) r.push(n); else runs.push([n]) }
  return `${list.length === 1 ? 'Week' : 'Weeks'} ${runs.map((r) => range(r[0]!, r[r.length - 1]!)).join(', ')}`
}
// The prescription used most often (the later one on a tie), kept as the exercise's usual numbers.
export function usualRx(weeks: PlanWeek[], session: number, count: number): number {
  const use = weeksByRx(weeks, session, count).map((w) => w.length)
  return use.lastIndexOf(Math.max(...use)) + 1
}
// Working sets include holds and control work, and leave out cardio and mobility.
export const countsAsWorking = (m: Mode | undefined) => m !== 'cardio' && m !== 'mobility'
export function weekTotals(week: PlanWeek, sessions: { exercises: { mode?: Mode; rx?: RxRow[] | null }[] }[]): { sets: number; cardio: number } {
  let sets = 0, cardio = 0
  for (const d of week.days) for (const e of sessions[d.session - 1]?.exercises ?? []) {
    const r = e.rx?.[d.rx - 1]
    if (!r) continue
    if (e.mode === 'cardio') cardio += (r.sets * r.high) / 60
    else if (countsAsWorking(e.mode)) sets += r.sets
  }
  return { sets, cardio: Math.round(cardio) }
}

// The usual numbers written into the ordinary columns, ready for save_programme.
export function withUsual<S extends { exercises: (Row & { rx?: RxRow[] | null })[] }>(sessions: S[], weeks: PlanWeek[] | null): S[] {
  if (!weeks) return sessions.map((s) => ({ ...s, exercises: s.exercises.map((e) => ({ ...e, rx: null })) }))
  return sessions.map((s, i) => {
    const n = usualRx(weeks, i + 1, s.exercises[0]?.rx?.length ?? 1)
    return { ...s, exercises: s.exercises.map((e) => applyRx(e, n)) }
  })
}
