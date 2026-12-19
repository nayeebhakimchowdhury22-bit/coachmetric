import { test } from 'node:test'
import assert from 'node:assert/strict'
import { success, ruleText, week, hhmm, toMinutes, type Rule } from './habits.ts'

const yes: Rule = { kind: 'yesno', lo: null, hi: null, per_week: null, unit: null }
const sleep: Rule = { kind: 'time', lo: toMinutes('22:30'), hi: toMinutes('06:00'), per_week: null, unit: null }

test('time windows cross midnight', () => {
  assert.equal(success(sleep, toMinutes('23:15')), true)
  assert.equal(success(sleep, toMinutes('05:59')), true)
  assert.equal(success(sleep, toMinutes('12:00')), false)
  assert.equal(hhmm(1350), '22:30')
})

test('rule text reads plainly', () => {
  assert.equal(ruleText({ kind: 'number', lo: 2, hi: null, per_week: null, unit: 'litres' }), 'At least 2 litres, every day')
  assert.equal(ruleText({ ...yes, per_week: 3 }), 'Done, 3 days a week')
  assert.equal(ruleText(sleep), 'Between 22:30 and 06:00, every day')
})

test('week markers distinguish achieved, below, missing, future, paused and locked', () => {
  // Week of Mon 14 Dec; today Thu 17 Dec.
  const w = week('2026-12-17', '2026-12-17', { starts_on: '2026-12-01', ends_on: null, locked: false },
    { kind: 'number', lo: 2, hi: null, per_week: null, unit: 'L' },
    [{ local_date: '2026-12-14', value: 2.5 }, { local_date: '2026-12-15', value: 1 }], [{ starts_on: '2026-12-16', ends_on: '2026-12-16' }])
  assert.deepEqual(w.markers.map((m) => m.state), ['achieved', 'below', 'paused', 'missing', 'future', 'future', 'future'])
  assert.deepEqual([w.done, w.due], [1, 3])
  const locked = week('2026-12-17', '2026-12-17', { starts_on: '2026-12-01', ends_on: null, locked: true }, yes, [], [])
  assert.equal(locked.markers[0]!.state, 'locked')
})

test('N a week: due is N and done is capped', () => {
  const w = week('2026-12-20', '2026-12-20', { starts_on: '2026-12-01', ends_on: null, locked: false }, { ...yes, per_week: 2 },
    ['14', '15', '16'].map((d) => ({ local_date: `2026-12-${d}`, value: 1 })), [])
  assert.deepEqual([w.done, w.due], [2, 2])
})
