// CM11 plan builder and workout screen. Pure helpers, so the numbers shown to a coach and a client
// can be checked by hand: load units, how a prescription reads, the starter template and resuming.
import { KG_PER_LB } from '../domain/units.ts'
import { amountText, isMinutes, secondsText, type Unit } from './weekly.ts'

export type LoadUnit = 'kg' | 'lb'
export type EffortKind = 'rpe' | 'rir'

// Loads are stored in kilograms (two decimal places). A coach or client may think in pounds.
export function toStoredKg(value: number, unit: LoadUnit): number {
  const kg = unit === 'lb' ? value * KG_PER_LB : value
  return Math.round(kg * 100) / 100
}

// Stored kilograms shown in the chosen unit, to one decimal place (135 lb survives the round trip).
export function fromStoredKg(kg: number, unit: LoadUnit): number {
  const v = unit === 'lb' ? kg / KG_PER_LB : kg
  return Math.round(v * 10) / 10
}

export const REST_OPTIONS = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300] as const

export function restText(seconds: number): string {
  if (seconds < 60 || (seconds < 120 && seconds % 60)) return `${seconds} s`
  const m = Math.floor(seconds / 60), s = seconds % 60
  return s ? `${m} min ${s} s` : `${m} min`
}

export function effortText(kind: EffortKind | null, value: number | null): string | null {
  if (kind === null || value === null) return null
  const v = Number(value)
  return kind === 'rpe' ? `RPE ${v}` : `${v} ${v === 1 ? 'rep' : 'reps'} in reserve`
}

export type Prescription = {
  sets: number; rep_low: number; rep_high: number; start_kg: number | null; load_unit: LoadUnit
  effort_kind: EffortKind | null; effort: number | null; rest_seconds: number | null; tempo: string | null
  // Left out means ordinary reps, both sides together.
  unit?: Unit; per_side?: boolean
}

export const repsText = (low: number, high: number) => (low === high ? `${low}` : `${low}–${high}`)

// "3 × 6–8", "2 × 20–40 s", "3 × 8–10 each side"; one long timed set is just "15 min".
export function setsText(x: Pick<Prescription, 'sets' | 'rep_low' | 'rep_high' | 'unit' | 'per_side'>): string {
  const amount = amountText(x.rep_low, x.rep_high, x.unit, x.per_side)
  return x.sets === 1 && isMinutes(x.unit, x.rep_low) ? amount : `${x.sets} × ${amount}`
}

// "3 × 6–8 reps · 135 lb · 2 reps in reserve · rest 2 min · tempo 3-1-X-0"
export function rxParts(x: Prescription): string[] {
  const parts = [x.unit === 'seconds' ? setsText(x) : `${x.sets} × ${repsText(x.rep_low, x.rep_high)} reps${x.per_side ? ' each side' : ''}`]
  if (x.start_kg !== null) parts.push(`${fromStoredKg(x.start_kg, x.load_unit)} ${x.load_unit}`)
  const e = effortText(x.effort_kind, x.effort)
  if (e) parts.push(e)
  if (x.rest_seconds) parts.push(`rest ${restText(x.rest_seconds)}`)
  if (x.tempo) parts.push(`tempo ${x.tempo}`)
  return parts
}

// The same prescription as labelled tiles for the client's workout page: Sets, Load, Effort, Rest, Tempo.
// Each tile carries a tone so it reads like the coach's exercise page (colour always beside a word).
export type RxFact = { key: 'sets' | 'load' | 'effort' | 'rest' | 'tempo'; label: string; value: string }
export function rxFacts(x: Prescription): RxFact[] {
  const out: RxFact[] = [{ key: 'sets', label: x.sets === 1 && isMinutes(x.unit, x.rep_low) ? 'Time' : 'Sets', value: setsText(x) }]
  if (x.start_kg !== null) out.push({ key: 'load', label: 'Load', value: `${fromStoredKg(x.start_kg, x.load_unit)} ${x.load_unit}` })
  const e = effortText(x.effort_kind, x.effort)
  if (e) out.push({ key: 'effort', label: 'Effort', value: e })
  if (x.rest_seconds) out.push({ key: 'rest', label: 'Rest', value: restText(x.rest_seconds) })
  if (x.tempo) out.push({ key: 'tempo', label: 'Tempo', value: x.tempo })
  return out
}

export function move<T>(list: T[], from: number, by: -1 | 1): T[] {
  const to = from + by
  if (to < 0 || to >= list.length) return list
  const out = [...list]
  ;[out[from], out[to]] = [out[to], out[from]]
  return out
}

// ---------- logged sets ----------
// What a client types for a timed set: minutes for cardio, seconds for a hold. Reps otherwise.
export const entryUnit = (unit: Unit | undefined, low: number): 'reps' | 's' | 'min' => (unit !== 'seconds' ? 'reps' : isMinutes(unit, low) ? 'min' : 's')
export const toEntry = (amount: number, u: 'reps' | 's' | 'min') => String(u === 'min' ? Math.round((amount / 60) * 10) / 10 : amount)
// One finished set in words: "60 kg × 8", "45 s", "15 min".
export type DoneSet = { kg: number | string; reps: number; seconds?: number | null }
export const doneText = (s: DoneSet, unit: LoadUnit = 'kg') =>
  s.seconds ? `${Number(s.kg) > 0 ? `${fromStoredKg(Number(s.kg), unit)} ${unit} × ` : ''}${secondsText(s.seconds)}` : `${unit === 'lb' ? fromStoredKg(Number(s.kg), 'lb') : Number(s.kg)} ${unit} × ${s.reps}`
// A set with something in it: a rep, or time on the clock.
export const wasDone = (s: { reps: number; seconds?: number | null }) => s.reps > 0 || !!s.seconds

// ---------- starter template ----------
// Original CoachMetric starter: four sessions, built-in exercises by name, editable before saving.
type StarterEx = { name: string; sets: number; reps: [number, number]; rir?: number; rest: number; alternatives?: string[] }
export const UPPER_LOWER: { name: string; exercises: StarterEx[] }[] = [
  { name: 'Upper A', exercises: [
    { name: 'Bench press', sets: 3, reps: [6, 8], rir: 2, rest: 150, alternatives: ['Incline DB press', 'Push-up'] },
    { name: 'Barbell row', sets: 3, reps: [8, 10], rir: 2, rest: 120, alternatives: ['DB row', 'Seated cable row'] },
    { name: 'Overhead press', sets: 3, reps: [8, 10], rir: 2, rest: 120, alternatives: ['DB shoulder press'] },
    { name: 'Lat pulldown', sets: 3, reps: [10, 12], rest: 90, alternatives: ['Pull-up'] },
    { name: 'Triceps pushdown', sets: 2, reps: [12, 15], rest: 60 },
  ] },
  { name: 'Lower A', exercises: [
    { name: 'Back squat', sets: 3, reps: [5, 8], rir: 2, rest: 180, alternatives: ['Goblet squat', 'Front squat'] },
    { name: 'Romanian deadlift', sets: 3, reps: [8, 10], rir: 2, rest: 120 },
    { name: 'Leg press', sets: 3, reps: [10, 12], rest: 90, alternatives: ['Split squat'] },
    { name: 'Leg curl', sets: 3, reps: [10, 12], rest: 60 },
    { name: 'Calf raise', sets: 3, reps: [12, 15], rest: 60 },
  ] },
  { name: 'Upper B', exercises: [
    { name: 'Incline DB press', sets: 3, reps: [8, 10], rir: 2, rest: 120, alternatives: ['Bench press', 'Push-up'] },
    { name: 'Seated cable row', sets: 3, reps: [10, 12], rest: 90, alternatives: ['DB row'] },
    { name: 'DB shoulder press', sets: 3, reps: [10, 12], rest: 90, alternatives: ['Overhead press'] },
    { name: 'Pull-up', sets: 3, reps: [6, 10], rir: 2, rest: 120, alternatives: ['Lat pulldown'] },
    { name: 'Bicep curl', sets: 2, reps: [12, 15], rest: 60, alternatives: ['Hammer curl'] },
  ] },
  { name: 'Lower B', exercises: [
    { name: 'Deadlift', sets: 3, reps: [4, 6], rir: 2, rest: 180, alternatives: ['Romanian deadlift'] },
    { name: 'Split squat', sets: 3, reps: [8, 10], rest: 90, alternatives: ['Walking lunge'] },
    { name: 'Hip thrust', sets: 3, reps: [8, 12], rest: 90 },
    { name: 'Leg curl', sets: 3, reps: [10, 12], rest: 60 },
    { name: 'Cable crunch', sets: 3, reps: [12, 15], rest: 60 },
  ] },
]

export type StarterSession = { name: string; exercises: (Prescription & { exercise_id: string; alternatives: string[]; note: string | null })[] }

// Maps the starter's names to exercise ids, preferring the coach's own exercise of the same name over the
// built-in. A name the library doesn't have is left out (and so are such alternatives).
export function starterSessions(library: { id: string; name: string; workspace_id?: string | null; archived_at?: string | null; catalogue_id?: string | null }[]): StarterSession[] {
  const byName = new Map<string, string>()
  const live = library.filter((x) => !x.archived_at)
  // Original built-ins win over a catalogue movement with the same name, and the coach's own over both.
  for (const x of live) if (!x.workspace_id && x.catalogue_id) byName.set(x.name.toLowerCase(), x.id)
  for (const x of live) if (!x.workspace_id && !x.catalogue_id) byName.set(x.name.toLowerCase(), x.id)
  for (const x of live) if (x.workspace_id) byName.set(x.name.toLowerCase(), x.id)
  const idOf = (n: string) => byName.get(n.toLowerCase())
  return UPPER_LOWER.map((s) => ({
    name: s.name,
    exercises: s.exercises.filter((e) => idOf(e.name)).map((e) => ({
      exercise_id: idOf(e.name)!, sets: e.sets, rep_low: e.reps[0], rep_high: e.reps[1], start_kg: null, load_unit: 'kg' as const,
      effort_kind: e.rir === undefined ? null : ('rir' as const), effort: e.rir ?? null, rest_seconds: e.rest, tempo: null,
      alternatives: (e.alternatives ?? []).map(idOf).filter((x): x is string => !!x), note: null,
    })),
  })).filter((s) => s.exercises.length)
}

// ---------- resuming a workout ----------
export type DraftRow = { slot: string; set_number: number; kg: string; reps: string; warmup?: boolean }
export type WorkoutDraft = { v: 1; savedAt: string; rows: DraftRow[]; swaps: Record<string, string> }
export const DRAFT_HOURS = 12

// A kept draft is used only if it is recent and still matches the session's exercises and alternatives.
export function usableDraft(raw: string | null, now: number, slots: { exercise_id: string; alternatives: string[] }[]): WorkoutDraft | null {
  if (!raw) return null
  let d: WorkoutDraft
  try { d = JSON.parse(raw) } catch { return null }
  if (!d || d.v !== 1 || !Array.isArray(d.rows) || typeof d.savedAt !== 'string') return null
  if (!(now - Date.parse(d.savedAt) <= DRAFT_HOURS * 3600 * 1000)) return null
  const known = new Map(slots.map((s) => [s.exercise_id, s.alternatives]))
  if (!d.rows.length || d.rows.some((r) => !known.has(r.slot))) return null
  const swaps = d.swaps && typeof d.swaps === 'object' ? d.swaps : {}
  if (Object.entries(swaps).some(([slot, alt]) => !known.get(slot)?.includes(alt))) return null
  return { ...d, swaps }
}

// The session after the last one logged on this programme, in programme order; the first if none.
export function nextSession<T extends { id: string }>(ordered: T[], lastSessionId: string | null): T | null {
  if (!ordered.length) return null
  const i = lastSessionId ? ordered.findIndex((s) => s.id === lastSessionId) : -1
  return ordered[(i + 1) % ordered.length]
}
