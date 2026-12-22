import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dailyText, fieldKind, fromDraft, toDraft, type DailyField } from './daily-value.ts'
import { sessionSize, splitSessionName } from './session-name.ts'
import { rxNumberOn, type DayRow } from './weekly.ts'

const steps: DailyField = { key: 'steps', label: 'Steps', unit: '', min: 0, max: 100000, step: 1 }
const sleep: DailyField = { key: 'sleep_hours', label: 'Sleep', unit: 'h', min: 0, max: 16, step: 0.5 }
const energy: DailyField = { key: 'energy', label: 'Energy', unit: '', min: 1, max: 5, step: 1 }
const weight: DailyField = { key: 'weight', label: 'Body weight', unit: 'kg', min: 30, max: 300, step: 0.1 }

test('each measurement gets the right kind of control', () => {
  assert.deepEqual([steps, sleep, energy, weight].map(fieldKind), ['number', 'duration', 'rating', 'number'])
  assert.equal(fieldKind({ ...energy, min: 0, max: 10 }), 'rating') // a wider scale keeps its own range
})

test('zero is a value and empty is not', () => {
  assert.deepEqual(fromDraft(steps, { a: '0', b: '' }), { value: 0 })
  assert.deepEqual(fromDraft(steps, { a: ' ', b: '' }), { value: null })
  assert.equal(dailyText(steps, 0), '0')
  assert.equal(dailyText(sleep, 0), '0 h')
})

test('every minute of a duration survives being saved and shown again', () => {
  for (let m = 0; m <= 16 * 60; m++) {
    const r = fromDraft(sleep, { a: String(Math.floor(m / 60)), b: String(m % 60) })
    assert.ok('value' in r && r.value !== null)
    assert.deepEqual(toDraft(sleep, r.value), { a: String(Math.floor(m / 60)), b: String(m % 60) })
  }
  assert.ok('error' in fromDraft(sleep, { a: '7', b: '75' }))
  assert.ok('error' in fromDraft(sleep, { a: '16', b: '30' }))
  assert.equal(dailyText(sleep, 7.42), '7 h 25 min')
})

test('out-of-range numbers are explained, never clipped', () => {
  assert.ok('error' in fromDraft(weight, { a: '8', b: '' }))
  assert.ok('error' in fromDraft(energy, { a: '6', b: '' }))
  assert.deepEqual(fromDraft(weight, { a: '80,6', b: '' }), { value: 80.6 })
  assert.equal(dailyText(weight, 80.6), '80.6 kg')
  assert.equal(dailyText(energy, 4), '4 of 5')
})

test('a day prefix is split only when it is unambiguous', () => {
  assert.deepEqual(splitSessionName('Day 3: Conditioning and mobility'), { day: 'Day 3', title: 'Conditioning and mobility' })
  assert.deepEqual(splitSessionName('day 2 – Upper'), { day: 'Day 2', title: 'Upper' })
  assert.deepEqual(splitSessionName('Session B - Pull'), { day: 'Session B', title: 'Pull' })
  for (const n of ['Day 3', 'Upper A', 'Day 3 legs', 'Leg day 3: heavy', '3-day split', 'Day 1-2: Full body']) assert.deepEqual(splitSessionName(n), { day: null, title: n })
  assert.equal(sessionSize(7, 19), '7 exercises · 19 sets')
  assert.equal(sessionSize(1, 1), '1 exercise · 1 set')
})

test('a moved session keeps the numbers of the week it was planned in', () => {
  const days: DayRow[] = [{ week: 1, day: 5, phase: 'learn', session_id: 's', rx: 1 }, { week: 2, day: 5, phase: 'build', session_id: 's', rx: 2 }]
  assert.equal(rxNumberOn(days, 's', '2026-12-07', 2, '2026-12-14'), 2)
  assert.equal(rxNumberOn(days, 's', '2026-12-07', 2, '2026-12-14', '2026-12-11'), 1)
  assert.equal(rxNumberOn(days, 's', '2026-12-07', null, '2026-12-14'), 0)
})
