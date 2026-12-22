import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionItems, checkinItems, monthDays, weekDays, summary, type Planned, type Logged } from './calendar.ts'

const P = (o: Partial<Planned>): Planned => ({ rule_id: 'r1', client_id: 'c1', session_id: 'up', session_name: 'Upper A', original_date: o.local_date!, local_date: '2027-01-04', local_time: '07:00', moved: false, ...o })
const L = (o: Partial<Logged>): Logged => ({ id: 'w1', client_id: 'c1', session_id: 'up', local_date: '2027-01-04', session_name: 'Upper A', ...o })

test('a planned session matches a log of the same session in the same week, even a day late', () => {
  const items = sessionItems([P({ local_date: '2027-01-04' }), P({ rule_id: 'r2', session_id: 'lo', session_name: 'Lower A', local_date: '2027-01-07' })],
    [L({ local_date: '2027-01-05' })], '2027-01-07')
  assert.deepEqual(items.map((i) => [i.title, i.status, i.note, !!i.move]), [['Upper A', 'done', 'Done Tue 5 Jan', false], ['Lower A', 'today', null, true]])
})

test('past sessions without a log are missed; logs with no plan show as extra workouts; other weeks do not match', () => {
  const items = sessionItems([P({ local_date: '2027-01-04' })], [L({ id: 'w9', local_date: '2027-01-11' }), L({ id: 'w8', session_id: null, session_name: null, local_date: '2027-01-04' })], '2027-01-06')
  assert.deepEqual(items.map((i) => [i.kind, i.status, i.title]), [['session', 'missed', 'Upper A'], ['workout', 'logged', 'Upper A'], ['workout', 'logged', 'Workout']])
})

test('a moved session says where it came from and can be moved again until it is done', () => {
  const [i] = sessionItems([P({ original_date: '2027-01-04', local_date: '2027-01-06', moved: true })], [], '2027-01-05')
  assert.equal(i.note, 'Moved from Mon 4 Jan')
  assert.deepEqual(i.move, { rule: 'r1', on: '2027-01-04' })
})

test('check-ins are due the Monday after the week, for clients who had joined by then', () => {
  const clients = [{ id: 'a', name: 'A', joined: '2026-12-01' }, { id: 'b', name: 'B', joined: '2027-01-05' }]
  const items = checkinItems(clients, [{ id: 'k1', client_id: 'a', week_start: '2026-12-28' }], [{ client_id: 'a', week_start: '2027-01-04' }], '2027-01-02', '2027-01-24', '2027-01-11')
  assert.deepEqual(items.map((i) => [i.client_id, i.date, i.status]), [
    ['a', '2027-01-04', 'submitted'], ['a', '2027-01-11', 'skipped'], ['b', '2027-01-11', 'due'], ['a', '2027-01-18', 'expected'], ['b', '2027-01-18', 'expected']])
  assert.equal(checkinItems(clients, [], [], '2027-01-04', '2027-01-04', '2027-01-06')[0].status, 'overdue')
})

test('each client’s check-in lands on their own check-in day', () => {
  const clients = [{ id: 'mon', name: 'M', joined: '2026-12-01', day: 1 }, { id: 'thu', name: 'T', joined: '2026-12-01', day: 4 }, { id: 'sun', name: 'S', joined: '2026-12-01', day: 7 }]
  const items = checkinItems(clients, [{ id: 'k', client_id: 'sun', week_start: '2027-01-04' }], [], '2027-01-04', '2027-01-10', '2027-01-06')
  assert.deepEqual(items.map((i) => [i.client_id, i.date, i.status]), [['mon', '2027-01-04', 'overdue'], ['thu', '2027-01-07', 'expected'], ['sun', '2027-01-10', 'submitted']])
  // Every client appears exactly once in any week.
  for (const d of [1, 2, 3, 4, 5, 6, 7]) assert.equal(checkinItems([{ ...clients[0]!, day: d }], [], [], '2027-02-01', '2027-02-07', '2027-02-03').length, 1)
})

test('month and week grids start on Monday', () => {
  const m = monthDays('2027-02-14')
  assert.equal(m.length, 42); assert.equal(m[0], '2027-02-01'); assert.equal(m[41], '2027-03-14')
  assert.deepEqual([weekDays('2027-01-07')[0], weekDays('2027-01-07')[6]], ['2027-01-04', '2027-01-10'])
  assert.deepEqual(summary(sessionItems([P({ local_date: '2027-01-04' }), P({ rule_id: 'r2', local_date: '2027-01-05' })], [], '2027-01-01')), ['2 sessions'])
})
