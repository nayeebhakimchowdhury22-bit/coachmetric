// The shape of the programme library dataset (coachmetric.programmes.v1).
import type { Mode, Phase, Unit } from './weekly.ts'

export type LibraryExercise = {
  order: number; exercise_id: string; name: string; sets: number; unit: Unit; minimum: number; maximum: number; per_side: boolean
  rest_seconds: number; effort_mode: Mode; rir?: number; rir_floor?: number; override?: string
}
export type LibraryProgramme = {
  template_key: string; library_order: number; version: number; name: string; goal: string; level: string; weeks: number; days_per_week: number
  estimated_minutes: number[]; kit: string; for_whom: string; coach_brief: string; reference_id: string; working_sets_range: number[]
  sessions: { key: string; name: string }[]
  calendar: { week: number; phase: Phase; schedule: { day: number; session: string; prescription: string }[]; working_sets: number; cardio_minutes: number }[]
  prescriptions: Record<string, { name: string; exercises: LibraryExercise[] }>
}
export type Library = {
  format: string; catalogue_file: string; catalogue_sha256: string; status: string; reference_note: string
  summary: { templates: number; session_designs: number; scheduled_sessions: number; distinct_exercises: number; scheduled_exercise_slots: number }
  sources: { id: string; title: string; url: string }[]
  legacy_suggestions: { legacy_label: string; suggested_template_key: string }[]
  conventions: { days: string; lookup: string; counts: string; warm_up: string; effort: string; progression: string; adjustment: string; phases: Record<Phase, string> }
  exercise_index: Record<string, { name: string; equipment: string; status: string; review: string }>
  programmes: LibraryProgramme[]
}
