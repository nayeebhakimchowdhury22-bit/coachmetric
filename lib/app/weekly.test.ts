import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amountText, weekOn, dateOf, endOf, rxNumber, applyRx, weeksByRx, weeksText, usualRx, withUsual, type DayRow, type PlanWeek } from './weekly.ts'
import { setsText, rxParts, rxFacts, doneText, entryUnit, toEntry } from './plan.ts'
import { weekTraining, type PlanSession, type Workout } from './training.ts'

test('amounts read as reps, seconds or minutes', () => {
  assert.equal(amountText(8, 10), '8–10'); assert.equal(amountText(8, 10, 'reps', true), '8–10 each side')
  assert.equal(amountText(20, 40, 'seconds'), '20–40 s'); assert.equal(amountText(900, 900, 'seconds'), '15 min')
  const base = { start_kg: null, load_unit: 'kg' as const, effort_kind: null, effort: null, rest_seconds: null, tempo: null }
  assert.equal(setsText({ sets: 2, rep_low: 20, rep_high: 40, unit: 'seconds' }), '2 × 20–40 s')
  assert.equal(setsText({ sets: 1, rep_low: 1080, rep_high: 1080, unit: 'seconds' }), '18 min')
  assert.deepEqual(rxParts({ ...base, sets: 3, rep_low: 8, rep_high: 10, per_side: true }), ['3 × 8–10 reps each side'])
  assert.deepEqual(rxFacts({ ...base, sets: 1, rep_low: 900, rep_high: 900, unit: 'seconds' })[0], { key: 'sets', label: 'Time', value: '15 min' })
  assert.equal(doneText({ kg: 0, reps: 0, seconds: 45 }), '45 s'); assert.equal(doneText({ kg: 60, reps: 8 }), '60 kg × 8')
  assert.equal(entryUnit('seconds', 900), 'min'); assert.equal(entryUnit('seconds', 20), 's'); assert.equal(entryUnit('reps', 8), 'reps')
  assert.equal(toEntry(1080, 'min'), '18')
})

test('weeks count from the start date, whatever day that is', () => {
  assert.deepEqual(weekOn('2026-12-23', '2026-12-23', 8), { week: 1, state: 'during' })
  assert.deepEqual(weekOn('2026-12-23', '2026-12-29', 8), { week: 1, state: 'during' })
  assert.deepEqual(weekOn('2026-12-23', '2026-12-30', 8), { week: 2, state: 'during' })
  assert.deepEqual(weekOn('2026-12-23', '2026-12-22', 8), { week: 1, state: 'before' })
  assert.deepEqual(weekOn('2026-12-23', '2027-03-01', 8), { week: 8, state: 'after' })
  assert.equal(dateOf('2026-12-23', 2, 3), '2027-01-01'); assert.equal(endOf('2026-12-21', 6), '2027-01-31')
})

const days: DayRow[] = [
  { week: 1, day: 1, phase: 'learn', session_id: 'a', rx: 1 }, { week: 1, day: 3, phase: 'learn', session_id: 'b', rx: 1 },
  { week: 2, day: 1, phase: 'build', session_id: 'a', rx: 2 }, { week: 3, day: 1, phase: 'reset', session_id: 'b', rx: 3 },
]
test('a session uses its prescription for the week, or its latest earlier one', () => {
  assert.equal(rxNumber(days, 'a', 2), 2); assert.equal(rxNumber(days, 'a', 3), 2); assert.equal(rxNumber(days, 'b', 2), 1); assert.equal(rxNumber(days, 'x', 1), 1)
  const row = { sets: 3, rep_low: 8, rep_high: 10, rest_seconds: 90, effort_kind: 'rir', effort: 2, rx: [{ sets: 2, low: 6, high: 8, rest: 120, effort: 3 }] }
  assert.deepEqual({ ...applyRx(row, 1), rx: 0 }, { sets: 2, rep_low: 6, rep_high: 8, rest_seconds: 120, effort_kind: 'rir', effort: 3, rx: 0 })
  assert.equal(applyRx(row, 9), row)
})

test('schedules are described by the weeks they cover', () => {
  const w: PlanWeek[] = [1, 2, 2, 3, 2, 2].map((rx, i) => ({ phase: i ? 'build' : 'learn', days: [{ day: 1, session: 1, rx }] }))
  assert.deepEqual(weeksByRx(w, 1, 3).map(weeksText), ['Week 1', 'Weeks 2–3, 5–6', 'Week 4'])
  assert.equal(usualRx(w, 1, 3), 2); assert.equal(weeksText([]), 'Not scheduled')
  const e = { sets: 1, rep_low: 1, rep_high: 1, rest_seconds: null, effort_kind: null, effort: null, rx: [1, 2, 3].map((n) => ({ sets: n, low: n, high: n + 1, rest: n, effort: null })) }
  assert.equal(withUsual([{ exercises: [e] }], w)[0].exercises[0].sets, 2)
  assert.equal(withUsual([{ exercises: [e] }], null)[0].exercises[0].rx, null)
})

test('a session planned twice in a week needs two workouts', () => {
  const s = (id: string, position: number): PlanSession => ({ id, name: id, position, exercises: [] })
  const w = (id: string, session_id: string, local_date: string): Workout => ({ id, session_id, local_date, started_at: null, completed_at: `${local_date}T10:00:00Z`, sets: [{ exercise_id: 'x', set_number: 1, kg: 0, reps: 0, seconds: 30, warmup: false }] })
  const plan = [s('a', 1), s('b', 2), s('a', 3)]
  const one = weekTraining('2026-12-21', plan, [w('1', 'a', '2026-12-21'), w('2', 'b', '2026-12-23')])
  assert.deepEqual([one.planned, one.completed, one.unlogged.map((x) => x.id)], [3, 2, ['a']])
  assert.equal(one.cards[0].done_sets, 1) // a timed set counts as done
  assert.equal(weekTraining('2026-12-21', plan, [w('1', 'a', '2026-12-21'), w('2', 'b', '2026-12-23'), w('3', 'a', '2026-12-25')]).completed, 3)
})
