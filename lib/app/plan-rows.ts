// Turns session_exercises rows from the database into the shapes the editor and workout screen use.
import type { EffortKind, LoadUnit } from './plan.ts'

export type ExerciseRow = {
  exercise_id: string; sets: number; rep_low: number; rep_high: number; start_kg: number | string | null
  load_unit: string; effort_kind: string | null; effort: number | string | null; rest_seconds: number | null; tempo: string | null
  alternatives: string[] | null; note: string | null
}

export function toEditorExercise(e: ExerciseRow) {
  return {
    exercise_id: e.exercise_id, sets: e.sets, rep_low: e.rep_low, rep_high: e.rep_high,
    start_kg: e.start_kg === null ? null : Number(e.start_kg), load_unit: (e.load_unit === 'lb' ? 'lb' : 'kg') as LoadUnit,
    effort_kind: (e.effort_kind === 'rpe' || e.effort_kind === 'rir' ? e.effort_kind : null) as EffortKind | null,
    effort: e.effort === null ? null : Number(e.effort), rest_seconds: e.rest_seconds, tempo: e.tempo,
    alternatives: e.alternatives ?? [], note: e.note,
  }
}
