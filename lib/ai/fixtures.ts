// Synthetic fixtures for the assistance rules. Invented people and numbers only.
import { addDays } from '../domain/dates.ts'
import type { Bundle } from './bundle.ts'

export const SQ = '00000000-0000-4000-8000-0000000000a1'
export const BP = '00000000-0000-4000-8000-0000000000a2'

export function emptyBundle(today = '2026-12-21', o: Partial<Bundle> = {}): Bundle {
  return {
    client: { id: 'c1', goal: 'get_stronger', joined: '2026-09-01', archived: false, time_zone: 'Europe/London', units: 'metric' },
    today, metrics: [{ key: 'weight', enabled: true }, { key: 'steps', enabled: true }, { key: 'sleep_hours', enabled: true }],
    observations: [], targets: [], phases: [],
    assignments: [{ id: 'a1', version_id: 'v1', programme_id: 'p1', programme: 'Strength block', from: '2026-09-01', to: null }],
    occurrences: [],
    sessions: [{ id: 's1', name: 'Lower A', version_id: 'v1', position: 1, exercises: [{ exercise: SQ, sets: 3, rep_low: 8, rep_high: 8, kg: 80, effort_kind: 'rpe', effort: 8 }] },
      { id: 's2', name: 'Upper A', version_id: 'v1', position: 2, exercises: [{ exercise: BP, sets: 3, rep_low: 6, rep_high: 10, kg: 60, effort_kind: null, effort: null }] }],
    workouts: [], exercises: [{ id: SQ, name: 'Back squat', equipment: 'barbell' }, { id: BP, name: 'Bench press', equipment: 'barbell' }],
    checkins: [], questions: [], skips: [], habits: [], actions: [], devices: [],
    ...o,
  }
}

let n = 0
export const workout = (date: string, session: string, sets: { ex: string; kg: number; reps: number; warmup?: boolean; sub?: string }[], version = 'v1') => ({
  id: `w${++n}`, session, version_id: version, date, completed_at: `${date}T18:00:00Z`,
  sets: sets.map((s, i) => ({ exercise: s.ex, n: i + 1, kg: s.kg, reps: s.reps, warmup: !!s.warmup, substitute_for: s.sub ?? null })),
})
export const occ = (date: string, session = 's1', status?: 'cancelled' | 'unknown') => ({ rule: 'r1', session, planned: date, date, moved: false, weekday: ((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1, ...(status ? { status } : {}) })
export const daysFrom = (from: string, count: number, step = 1) => Array.from({ length: count }, (_, i) => addDays(from, i * step))
