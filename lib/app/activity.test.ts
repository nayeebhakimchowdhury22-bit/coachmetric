import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayActivity, level, describe, loggedShare } from './activity.ts'

test('days before joining and after today are marked apart from days with nothing logged', () => {
  const cells = dayActivity({ from: '2026-12-14', to: '2026-12-20', today: '2026-12-19', joined: '2026-12-15',
    obs: [{ local_date: '2026-12-15', metric_key: 'steps' }, { local_date: '2026-12-15', metric_key: 'steps' }, { local_date: '2026-12-16', metric_key: 'weight' },
      { local_date: '2026-12-16', metric_key: 'steps' }, { local_date: '2026-12-16', metric_key: 'sleep_hours' }, { local_date: '2026-12-16', metric_key: 'energy' }],
    workouts: [{ local_date: '2026-12-17' }] })
  assert.deepEqual(cells.map((c) => c.state), ['before', 'day', 'day', 'day', 'day', 'day', 'future'])
  assert.deepEqual(cells.map(level), [0, 1, 3, 1, 0, 0, 0])
  assert.equal(describe(cells[0]!), 'Before coaching started')
  assert.equal(describe(cells[1]!), 'Logged 1 metric')
  assert.equal(describe(cells[3]!), 'Logged a workout')
  assert.equal(describe(cells[4]!), 'Nothing logged')
  assert.deepEqual(loggedShare(cells), { logged: 3, days: 5 })
})
