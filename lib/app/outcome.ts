// What a finished workout is compared with: the last time each exercise was done, and earlier bests. Pure and
// read-only. It says nothing when there is no earlier result to compare with.
import { fromStoredKg, type LoadUnit } from './plan.ts'
import { personalRecords, type Workout } from './training.ts'

type S = { kg: number | string; reps: number; seconds?: number | null }
export type Change = { text: string; dir: 1 | 0 | -1 | null }

const r1 = (n: number) => Math.round(n * 10) / 10
// Heaviest load first; with the same load, total reps over the sets both workouts have; for holds, total time.
export function changeSince(now: S[], last: S[] | null | undefined, unit: LoadUnit = 'kg'): Change {
  if (!last?.length || !now.length) return { text: 'First result', dir: null }
  const n = Math.min(now.length, last.length)
  if (now.some((s) => s.seconds)) {
    const sum = (x: S[]) => x.slice(0, n).reduce((p, s) => p + (s.seconds ?? 0), 0)
    const d = sum(now) - sum(last)
    return d === 0 ? { text: 'Same as last time', dir: 0 } : { text: `${d > 0 ? '+' : '−'}${Math.abs(d)} s`, dir: d > 0 ? 1 : -1 }
  }
  const top = (x: S[]) => Math.max(...x.map((s) => Number(s.kg)))
  const dk = r1(fromStoredKg(top(now), unit) - fromStoredKg(top(last), unit))
  if (dk !== 0) return { text: `${dk > 0 ? '+' : '−'}${Math.abs(dk)} ${unit}`, dir: dk > 0 ? 1 : -1 }
  const reps = (x: S[]) => x.slice(0, n).reduce((p, s) => p + s.reps, 0)
  const d = reps(now) - reps(last)
  return d === 0 ? { text: 'Same as last time', dir: 0 } : { text: `${d > 0 ? '+' : '−'}${Math.abs(d)} ${Math.abs(d) === 1 ? 'rep' : 'reps'}`, dir: d > 0 ? 1 : -1 }
}

// The one line Today shows for a finished session: a record if there was one, otherwise how many exercises moved up.
export function sessionLine(history: Workout[], id: string, names: Map<string, string>, unitOf: (exercise: string) => LoadUnit = () => 'kg'): string | null {
  const w = history.find((x) => x.id === id)
  if (!w) return null
  const best = personalRecords(history, names, new Set([id])).sort((a, b) => (b.kg - b.previous_kg) - (a.kg - a.previous_kg))[0]
  if (best) { const u = unitOf(best.exercise_id); return `Personal best: ${best.name}, ${fromStoredKg(best.kg, u)} ${u} × ${best.reps}` }
  const before = history.filter((x) => x.id !== id && (x.local_date < w.local_date || (x.local_date === w.local_date && x.completed_at < w.completed_at)))
    .sort((a, b) => b.local_date.localeCompare(a.local_date) || b.completed_at.localeCompare(a.completed_at))
  let up = 0, compared = 0
  for (const ex of new Set(w.sets.map((s) => s.exercise_id))) {
    const pick = (x: Workout) => x.sets.filter((s) => s.exercise_id === ex && !s.warmup && (s.reps > 0 || s.seconds)).sort((a, b) => a.set_number - b.set_number)
    const last = before.map(pick).find((x) => x.length)
    if (!last) continue
    compared++
    if (changeSince(pick(w), last).dir === 1) up++
  }
  return compared && up ? `Up on last time in ${up} of ${compared} ${compared === 1 ? 'exercise' : 'exercises'}` : null
}
