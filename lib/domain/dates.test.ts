import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localDate, weekStart, sevenDayMean, adherence } from './dates.ts'

test('local date uses the workspace time zone, not UTC', () => {
  // 23:30 UTC on 30 June is already 1 July in London (BST).
  assert.equal(localDate(new Date('2026-06-30T23:30:00Z'), 'Europe/London'), '2026-07-01')
  // In winter London matches UTC.
  assert.equal(localDate(new Date('2026-12-18T23:30:00Z'), 'Europe/London'), '2026-12-18')
})

test('UK clock changes do not move the business date', () => {
  // Clocks go forward 29 March 2026 at 01:00 UTC.
  assert.equal(localDate(new Date('2026-03-29T00:59:00Z'), 'Europe/London'), '2026-03-29')
  assert.equal(localDate(new Date('2026-03-29T01:01:00Z'), 'Europe/London'), '2026-03-29')
  // Clocks go back 25 October 2026 at 01:00 UTC.
  assert.equal(localDate(new Date('2026-10-24T23:30:00Z'), 'Europe/London'), '2026-10-25')
})

test('weeks start on Monday', () => {
  assert.equal(weekStart('2026-12-18'), '2026-12-14') // Friday
  assert.equal(weekStart('2026-12-14'), '2026-12-14') // Monday
  assert.equal(weekStart('2026-12-20'), '2026-12-14') // Sunday
})

test('seven-day mean matches a hand-worked example and skips missing days', () => {
  const obs = [
    { date: '2026-12-12', value: 72.0 },
    { date: '2026-12-13', value: 71.6 },
    { date: '2026-12-15', value: 71.8 },
    { date: '2026-12-18', value: 71.0 },
    { date: '2026-12-05', value: 99 }, // outside the window
  ]
  // (72.0 + 71.6 + 71.8 + 71.0) / 4 = 71.6
  const r = sevenDayMean(obs, '2026-12-18')
  assert.equal(r.days, 4)
  assert.ok(Math.abs(r.mean! - 71.6) < 1e-9)
  assert.deepEqual(sevenDayMean([], '2026-12-18'), { mean: null, days: 0 })
})

test('a measured zero counts as a value', () => {
  assert.deepEqual(sevenDayMean([{ date: '2026-12-18', value: 0 }], '2026-12-18'), { mean: 0, days: 1 })
})

test('adherence states its numerator and denominator', () => {
  assert.deepEqual(adherence(['2026-12-12', '2026-12-12', '2026-12-14', '2026-12-30'], '2026-12-12', '2026-12-18'), { logged: 2, days: 7 })
})
