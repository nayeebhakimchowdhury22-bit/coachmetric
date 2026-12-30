import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueDate, joinedBy, openWeek, checkinState, dayName } from './checkin-day.ts'
import { addDays } from '../domain/dates.ts'

// The week of Monday 14 to Sunday 20 December 2026.
const W = '2026-12-14'

test('a check-in is due on the first check-in day on or after the Sunday that ends its week', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => dueDate(W, d)),
    ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-20'])
  assert.equal(dayName(4), 'Thursday')
})

test('the check-in opens on Monday, or on the Sunday for Sunday clients', () => {
  assert.equal(openWeek('2026-12-20', 1), '2026-12-07')
  assert.equal(openWeek('2026-12-20', 7), W)
  assert.equal(openWeek('2026-12-19', 7), '2026-12-07')
  for (const d of [1, 4, 7]) assert.equal(openWeek('2026-12-21', d), W)
})

test('a check-in is always open by the day it is due, whichever the day', () => {
  for (let day = 1; day <= 7; day++) for (let i = 0; i < 14; i++) {
    const today = addDays('2026-12-14', i)
    const w = openWeek(today, day)
    assert.ok(dueDate(addDays(w, 7), day) > today, `${today} ${day}: a later week is not due yet`)
  }
})

test('state: upcoming before the day, due from the day, then the next one once sent', () => {
  const none = () => false
  assert.deepEqual(checkinState('2026-12-22', 4, '2026-11-01', none), { due: false, week: W, on: '2026-12-24' })
  assert.deepEqual(checkinState('2026-12-24', 4, '2026-11-01', none), { due: true, week: W, on: '2026-12-24' })
  assert.deepEqual(checkinState('2026-12-24', 4, '2026-11-01', (w) => w === W), { due: false, week: '2026-12-21', on: '2026-12-31' })
  assert.deepEqual(checkinState('2026-12-20', 7, '2026-11-01', none), { due: true, week: W, on: '2026-12-20' })
  assert.deepEqual(checkinState('2026-12-22', 1, '2026-12-16', none), { due: false, week: '2026-12-21', on: '2026-12-28' }) // joined mid-week
})

test('a client owes a check-in only for weeks they had joined by the end of', () => {
  assert.equal(joinedBy('2026-12-30', '2026-12-21'), false) // joined on the Wednesday after: nothing overdue
  assert.equal(joinedBy('2026-12-30', '2026-12-28'), true) // their first check-in covers the week they joined
  assert.equal(joinedBy('2026-12-27', '2026-12-21'), true) // joined on its Sunday
  assert.equal(joinedBy('2026-12-28', '2026-12-21'), false)
})
