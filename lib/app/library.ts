// The programme library: 14 reviewed-structure templates, read from the dataset the app ships. A template is never
// edited in place. Using one writes an ordinary programme into the coach's workspace, so everything that already
// works on programmes (versions, editing, duplicating, assigning, logging) works on it too.
import raw from './programme-library.json' with { type: 'json' }
import type { Library, LibraryProgramme } from './library-types.ts'
import { withUsual, type Plan, type RxRow, type Unit, type Mode } from './weekly.ts'
import type { EffortKind, LoadUnit } from './plan.ts'

export const LIBRARY = raw as unknown as Library
export const TEMPLATES: LibraryProgramme[] = [...LIBRARY.programmes].sort((a, b) => a.library_order - b.library_order)
const PREFIX = 'cm.programme.'
export const slugOf = (t: { template_key: string }) => t.template_key.replace(PREFIX, '')
export const templateBySlug = (slug: string) => TEMPLATES.find((t) => slugOf(t) === slug) ?? null
export const templateByKey = (key: string | null | undefined) => TEMPLATES.find((t) => t.template_key === key) ?? null
export const sourceOf = (t: LibraryProgramme) => LIBRARY.sources.find((s) => s.id === t.reference_id) ?? null
// The template suggested in place of one of the older demonstration programmes, by its exact name.
export const suggestedFor = (name: string) => templateByKey(LIBRARY.legacy_suggestions.find((l) => l.legacy_label === name)?.suggested_template_key)

export const LEVELS = ['Beginner', 'Intermediate', 'Advanced'] as const
export const exerciseIds = (t: LibraryProgramme) => [...new Set(Object.values(t.prescriptions).flatMap((p) => p.exercises.map((e) => e.exercise_id)))]

export type LibrarySession = { name: string; exercises: {
  exercise_id: string; sets: number; rep_low: number; rep_high: number; start_kg: number | null; load_unit: LoadUnit; effort_kind: EffortKind | null; effort: number | null
  rest_seconds: number | null; tempo: string | null; alternatives: string[]; note: string | null; unit: Unit; per_side: boolean; mode: Mode; rx: RxRow[] | null }[] }

// The template as an ordinary programme. idOf turns a catalogue id (cm_...) into this database's exercise id;
// a missing exercise throws, because a programme is never saved with something left out.
export function templateProgramme(t: LibraryProgramme, idOf: (catalogueId: string) => string | undefined, loadUnit: LoadUnit = 'kg'): { name: string; sessions: LibrarySession[]; plan: Plan } {
  const keysOf = (s: string) => Object.keys(t.prescriptions).filter((k) => k.replace(/\d+$/, '') === s).sort((a, b) => Number(a.slice(s.length)) - Number(b.slice(s.length)))
  const weeks = t.calendar.map((w) => ({
    phase: w.phase,
    days: w.schedule.map((d) => ({ day: d.day, session: t.sessions.findIndex((s) => s.key === d.session) + 1, rx: keysOf(d.session).indexOf(d.prescription) + 1 })),
  }))
  const sessions: LibrarySession[] = t.sessions.map((s) => {
    const all = keysOf(s.key).map((k) => t.prescriptions[k]!.exercises)
    return {
      name: s.name,
      exercises: all[0]!.map((e, i) => {
        const id = idOf(e.exercise_id)
        if (!id) throw new Error(`missing_exercise:${e.name}`)
        return {
          exercise_id: id, sets: e.sets, rep_low: e.minimum, rep_high: e.maximum, start_kg: null, load_unit: loadUnit,
          effort_kind: e.rir === undefined ? null : ('rir' as const), effort: e.rir ?? null, rest_seconds: e.rest_seconds, tempo: null, alternatives: [],
          note: e.override ?? null, unit: e.unit, per_side: e.per_side, mode: e.effort_mode,
          rx: all.map((x) => ({ sets: x[i]!.sets, low: x[i]!.minimum, high: x[i]!.maximum, rest: x[i]!.rest_seconds, effort: x[i]!.rir ?? null })),
        }
      }),
    }
  })
  return { name: t.name, sessions: withUsual(sessions, weeks), plan: { weeks, progression: LIBRARY.conventions.progression, template_key: t.template_key, template_version: t.version } }
}
