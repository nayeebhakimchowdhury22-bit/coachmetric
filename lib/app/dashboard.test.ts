import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weeklySeries, weekStarts, change, greeting, pct, activeOn } from './dashboard.ts'

const clients = [
  { id: 'a', created_on: '2026-11-01', archived_on: null },
  { id: 'b', created_on: '2026-12-08', archived_on: null },
  { id: 'c', created_on: '2026-11-01', archived_on: '2026-12-02' },
]

test('week starts run oldest first and end on the given Monday', () => {
  assert.deepEqual(weekStarts('2026-12-07', 3), ['2026-11-23', '2026-11-30', '2026-12-07'])
})

test('active means created by the end of the week and not yet archived', () => {
  assert.equal(activeOn(clients[1], '2026-12-06'), false)
  assert.equal(activeOn(clients[1], '2026-12-13'), true)
  assert.equal(activeOn(clients[2], '2026-12-06'), false)
  assert.equal(activeOn(clients[2], '2026-12-01'), true)
})

test('rates keep their denominators and ignore archived clients', () => {
  const [w1, w2] = weeklySeries(
    ['2026-11-30', '2026-12-07'],
    clients,
    [{ client_id: 'a', week_start: '2026-11-30' }, { client_id: 'c', week_start: '2026-11-30' }, { client_id: 'b', week_start: '2026-12-07' }],
    [
      { client_id: 'a', local_date: '2026-12-01' },
      { client_id: 'a', local_date: '2026-12-01' }, // two metrics, same day: one logged day
      { client_id: 'a', local_date: '2026-12-02' },
      { client_id: 'b', local_date: '2026-12-08' },
    ],
    [{ local_date: '2026-12-03' }, { local_date: '2026-12-09' }, { local_date: '2026-12-10' }],
  )
  // Week of 30 Nov: c was archived on 2 Dec, so only a counts.
  assert.equal(w1.active, 1)
  assert.equal(w1.checkinRate, 1)
  assert.equal(w1.loggedDays, 2)
  assert.equal(w1.loggingRate, 2 / 7)
  assert.equal(w1.workouts, 1)
  // Week of 7 Dec: a and b active, b checked in.
  assert.equal(w2.active, 2)
  assert.equal(w2.checkinRate, 0.5)
  assert.equal(w2.loggingRate, 1 / 14)
  assert.equal(w2.workouts, 2)
})

test('a week with no clients has no rate, not zero', () => {
  const [w] = weeklySeries(['2026-10-05'], clients, [], [], [])
  assert.equal(w.checkinRate, null)
  assert.equal(pct(w.checkinRate), '–')
  assert.equal(change(0.5, null), null)
  assert.equal(change(0.75, 0.5), 0.25)
})

test('greeting follows the workspace clock', () => {
  assert.equal(greeting(new Date('2026-12-18T09:00:00Z'), 'Europe/London'), 'Good morning')
  assert.equal(greeting(new Date('2026-12-18T16:00:00Z'), 'Europe/London'), 'Good afternoon')
  assert.equal(greeting(new Date('2026-07-18T17:30:00Z'), 'Europe/London'), 'Good evening')
})
