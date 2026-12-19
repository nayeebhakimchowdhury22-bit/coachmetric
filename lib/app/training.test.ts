// CM12 acceptance fixture: two sessions of three in 48 and 52 minutes, one unlogged, one record.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weekTraining, personalRecords, previousSets, minutesBetween, type PlanSession, type Workout } from './training.ts'

const SQ = 'squat', BP = 'bench', RW = 'row'
const plan: PlanSession[] = [
  { id: 'A', name: 'Upper A', position: 1, exercises: [{ exercise_id: BP, name: 'Bench press', equipment: 'barbell', sets: 3, rep_low: 6, rep_high: 8, kg: 60 }, { exercise_id: RW, name: 'Cable row', equipment: 'cable', sets: 3, rep_low: 10, rep_high: 12, kg: 40 }] },
  { id: 'B', name: 'Lower A', position: 2, exercises: [{ exercise_id: SQ, name: 'Back squat', equipment: 'barbell', sets: 3, rep_low: 5, rep_high: 5, kg: 80 }] },
  { id: 'C', name: 'Upper B', position: 3, exercises: [{ exercise_id: BP, name: 'Bench press', equipment: 'barbell', sets: 3, rep_low: 6, rep_high: 8, kg: 60 }] },
]
const set = (exercise_id: string, n: number, kg: number, reps: number, warmup = false) => ({ exercise_id, set_number: n, kg, reps, warmup })
const W = (id: string, session_id: string, date: string, start: string | null, end: string, sets: Workout['sets']): Workout =>
  ({ id, session_id, local_date: date, started_at: start, completed_at: end, sets })

const history: Workout[] = [
  // Week before: bench 60 × 8, squat 80 × 5.
  W('h1', 'A', '2026-12-08', null, '2026-12-08T18:40:00Z', [set(BP, 1, 60, 8), set(BP, 2, 60, 8), set(RW, 1, 40, 12)]),
  W('h2', 'B', '2026-12-10', null, '2026-12-10T18:40:00Z', [set(SQ, 1, 80, 5), set(SQ, 2, 80, 5)]),
  // Review week (14 to 20 Dec): Upper A in 48 minutes with a bench record (62.5 × 8), Lower A in 52 minutes,
  // squat ties 80 × 5 (not a record) and a heavy warm-up single that must not count.
  W('w1', 'A', '2026-12-15', '2026-12-15T18:00:00Z', '2026-12-15T18:48:00Z', [set(BP, 1, 62.5, 8), set(BP, 2, 60, 8), set(RW, 1, 40, 12)]),
  W('w2', 'B', '2026-12-17', '2026-12-17T07:10:00Z', '2026-12-17T08:02:00Z', [set(SQ, 1, 100, 1, true), set(SQ, 2, 80, 5), set(SQ, 3, 75, 5)]),
]

test('two sessions of three in 48 and 52 minutes, one unlogged, one record', () => {
  const t = weekTraining('2026-12-14', plan, history)
  assert.equal(`${t.completed}/${t.planned}`, '2/3')
  assert.deepEqual(t.unlogged.map((s) => s.name), ['Upper B'])
  assert.deepEqual(t.cards.map((c) => c.minutes), [48, 52])
  const prs = t.cards.flatMap((c) => c.records)
  assert.equal(prs.length, 1)
  assert.deepEqual([prs[0]!.name, prs[0]!.kg, prs[0]!.reps, prs[0]!.previous_kg], ['Bench press', 62.5, 8, 60])
})

test('ties, warm-ups and first attempts are not records', () => {
  const names = new Map([[SQ, 'Back squat']])
  assert.equal(personalRecords([W('x', 'B', '2026-12-01', null, '2026-12-01T10:00:00Z', [set(SQ, 1, 90, 3)])], names, new Set(['x'])).length, 0)
  assert.equal(personalRecords(history, names, new Set(['w2'])).length, 0)
})

test('last time shows the previous comparable sets', () => {
  const p = previousSets(history, history[2]!, BP)
  assert.equal(p!.date, '2026-12-08'); assert.deepEqual(p!.sets.map((s) => s.kg), [60, 60])
  assert.equal(previousSets(history, history[0]!, BP), null)
})

test('minutes are unknown without a start time', () => {
  assert.equal(minutesBetween(null, '2026-12-15T18:48:00Z'), null)
})

test('the planned column includes effort, rest and tempo and keeps the coach unit', async () => {
  const { prescribed } = await import('./training.ts')
  const base = { exercise_id: 'b', name: 'Bench press', equipment: 'barbell', sets: 3, rep_low: 6, rep_high: 8, kg: 60 }
  assert.equal(prescribed(base), '3 × 6–8 at 60 kg')
  assert.equal(prescribed({ ...base, kg: 61.23, load_unit: 'lb', effort_kind: 'rpe', effort: 8, rest_seconds: 90, tempo: '3-1-X-0' }), '3 × 6–8 at 135 lb · RPE 8 · rest 90 s · tempo 3-1-X-0')
})
