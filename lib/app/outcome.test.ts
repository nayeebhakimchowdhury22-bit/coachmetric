import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeSince, sessionLine } from './outcome.ts'
import type { Workout } from './training.ts'

test('load first, then reps, then time; nothing earlier is a first result', () => {
  assert.deepEqual(changeSince([{ kg: 62.5, reps: 6 }], [{ kg: 60, reps: 8 }]), { text: '+2.5 kg', dir: 1 })
  assert.deepEqual(changeSince([{ kg: 60, reps: 9 }, { kg: 60, reps: 9 }], [{ kg: 60, reps: 8 }, { kg: 60, reps: 7 }]), { text: '+3 reps', dir: 1 })
  assert.deepEqual(changeSince([{ kg: 60, reps: 7 }], [{ kg: 60, reps: 8 }, { kg: 60, reps: 8 }]), { text: '−1 rep', dir: -1 })
  assert.deepEqual(changeSince([{ kg: 0, reps: 0, seconds: 45 }], [{ kg: 0, reps: 0, seconds: 30 }]), { text: '+15 s', dir: 1 })
  assert.deepEqual(changeSince([{ kg: 60, reps: 8 }], [{ kg: 60, reps: 8 }]), { text: 'Same as last time', dir: 0 })
  assert.deepEqual(changeSince([{ kg: 60, reps: 8 }], null), { text: 'First result', dir: null })
  assert.equal(changeSince([{ kg: 61.23, reps: 5 }], [{ kg: 58.97, reps: 5 }], 'lb').text, '+5 lb')
})

const W = (id: string, d: string, sets: [string, number, number][]): Workout => ({ id, session_id: 's', local_date: d, started_at: null, completed_at: `${d}T18:00:00Z`,
  sets: sets.map(([exercise_id, kg, reps], i) => ({ exercise_id, set_number: i + 1, kg, reps, warmup: false })) })
const names = new Map([['b', 'Bench press']])

test('a personal best wins; otherwise the count that moved up; otherwise nothing is claimed', () => {
  const a = W('1', '2026-12-01', [['b', 60, 8], ['r', 40, 10]])
  assert.equal(sessionLine([a, W('2', '2026-12-08', [['b', 62.5, 8], ['r', 40, 10]])], '2', names), 'Personal best: Bench press, 62.5 kg × 8')
  assert.equal(sessionLine([a, W('2', '2026-12-08', [['b', 60, 9], ['r', 40, 10]])], '2', names), 'Up on last time in 1 of 2 exercises')
  assert.equal(sessionLine([a, W('2', '2026-12-08', [['b', 60, 7], ['r', 40, 9]])], '2', names), null)
  assert.equal(sessionLine([W('2', '2026-12-08', [['b', 60, 8]])], '2', names), null)
})
