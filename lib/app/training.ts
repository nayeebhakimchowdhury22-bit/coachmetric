// CM12 review drill-down. Pure functions over the plan and the logged workouts, so the numbers on
// the review page can be checked by hand: sessions done out of planned, minutes, and records.
import { addDays } from '../domain/dates.ts'
import { rxParts, setsText, doneText, wasDone, fromStoredKg, type LoadUnit, type EffortKind } from './plan.ts'
import type { Unit } from './weekly.ts'

export type PlanExercise = { exercise_id: string; name: string; equipment: string; sets: number; rep_low: number; rep_high: number; kg: number | null
  load_unit?: LoadUnit; effort_kind?: EffortKind | null; effort?: number | null; rest_seconds?: number | null; tempo?: string | null; unit?: Unit; per_side?: boolean }
export type PlanSession = { id: string; name: string; position: number; exercises: PlanExercise[] }
export type LoggedSet = { exercise_id: string; set_number: number; kg: number; reps: number; seconds?: number | null; warmup: boolean; substitute_for?: string | null }
export type Workout = { id: string; session_id: string; local_date: string; started_at: string | null; completed_at: string; sets: LoggedSet[] }

export type SessionCard = { workout: Workout; session: PlanSession | null; minutes: number | null; done_sets: number; records: PR[] }
export type PR = { exercise_id: string; name: string; reps: number; kg: number; previous_kg: number; workout_id: string }
export type WeekTraining = { planned: number; completed: number; cards: SessionCard[]; unlogged: PlanSession[] }

export const minutesBetween = (start: string | null, end: string) =>
  start === null ? null : Math.round((Date.parse(end) - Date.parse(start)) / 60000)

const order = (a: Workout, b: Workout) => (a.local_date === b.local_date ? a.completed_at.localeCompare(b.completed_at) : a.local_date.localeCompare(b.local_date))

// Records: a completed working set (not a warm-up, at least one rep) whose load beats every earlier
// working set of the same exercise (same movement and equipment) at the same reps. Ties do not count,
// and a first attempt with nothing to compare against is not a record. One record per exercise and
// rep count per workout: the heaviest set.
export function personalRecords(history: Workout[], names: Map<string, string>, inWorkouts: Set<string>): PR[] {
  const best = new Map<string, number>() // `${exercise}|${reps}` → best earlier kg
  const out: PR[] = []
  for (const w of [...history].sort(order)) {
    const mine = new Map<string, LoggedSet>()
    for (const s of w.sets) {
      if (s.warmup || s.reps <= 0) continue
      const k = `${s.exercise_id}|${s.reps}`
      const cur = mine.get(k)
      if (!cur || s.kg > cur.kg) mine.set(k, s)
    }
    if (inWorkouts.has(w.id)) {
      for (const [k, s] of mine) {
        const prev = best.get(k)
        if (prev !== undefined && s.kg > prev) out.push({ exercise_id: s.exercise_id, name: names.get(s.exercise_id) ?? 'Exercise', reps: s.reps, kg: s.kg, previous_kg: prev, workout_id: w.id })
      }
    }
    for (const [k, s] of mine) best.set(k, Math.max(best.get(k) ?? -Infinity, s.kg))
  }
  return out
}

// The review week: which planned sessions were logged, in date order, and which were not. A schedule may plan the
// same session twice in a week, so each logged workout answers one planned entry. sessionOn gives the session as
// prescribed on a workout's own date, when that differs from the plan list.
export function weekTraining(week: string, plan: PlanSession[], history: Workout[], sessionOn?: (w: Workout) => PlanSession | null): WeekTraining {
  const end = addDays(week, 6)
  const inWeek = history.filter((w) => w.local_date >= week && w.local_date <= end).sort(order)
  const names = new Map(plan.flatMap((s) => s.exercises.map((x) => [x.exercise_id, x.name] as [string, string])))
  const prs = personalRecords(history.filter((w) => w.local_date <= end), names, new Set(inWeek.map((w) => w.id)))
  const cards = inWeek.map((w) => ({
    workout: w,
    session: sessionOn ? sessionOn(w) : plan.find((s) => s.id === w.session_id) ?? null,
    minutes: minutesBetween(w.started_at, w.completed_at),
    done_sets: w.sets.filter((s) => !s.warmup && wasDone(s)).length,
    records: prs.filter((p) => p.workout_id === w.id),
  }))
  const left = inWeek.map((w) => w.session_id)
  const planned = [...plan].sort((a, b) => a.position - b.position)
  const unlogged = planned.filter((s) => { const i = left.indexOf(s.id); if (i < 0) return true; left.splice(i, 1); return false })
  return { planned: planned.length, completed: planned.length - unlogged.length, cards, unlogged }
}

// The last earlier workout with this exercise, for the "last time" column.
export function previousSets(history: Workout[], before: Workout, exerciseId: string): { date: string; sets: LoggedSet[] } | null {
  const earlier = history.filter((w) => order(w, before) < 0 && w.sets.some((s) => s.exercise_id === exerciseId)).sort(order)
  const w = earlier[earlier.length - 1]
  return w ? { date: w.local_date, sets: w.sets.filter((s) => s.exercise_id === exerciseId).sort((a, b) => a.set_number - b.set_number) } : null
}

export const setText = (s: LoggedSet, unit: LoadUnit = 'kg') => `${doneText(s, unit)}${s.warmup ? ' (warm-up)' : ''}`
export const prescribed = (x: PlanExercise) => {
  const unit = x.load_unit ?? 'kg'
  const extra = rxParts({ sets: x.sets, rep_low: x.rep_low, rep_high: x.rep_high, start_kg: null, load_unit: unit, effort_kind: x.effort_kind ?? null,
    effort: x.effort ?? null, rest_seconds: x.rest_seconds ?? null, tempo: x.tempo ?? null }).slice(1)
  return `${setsText(x)}${x.kg !== null ? ` at ${unit === 'lb' ? `${fromStoredKg(x.kg, 'lb')} lb` : `${Number(x.kg)} kg`}` : ''}${extra.length ? ` · ${extra.join(' · ')}` : ''}`
}
