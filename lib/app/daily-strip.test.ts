import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayStrip } from './daily-strip.ts'

test('seven days ending today, oldest first', () => {
  const s = dayStrip('2026-12-19', [], 5)
  assert.equal(s.length, 7)
  assert.equal(s[0]!.d, '2026-12-13')
  assert.equal(s[6]!.d, '2026-12-19')
  assert.ok(s.every((x) => x.state === 'none' && x.logged === 0))
})

test('counts distinct measurements per day and marks complete days', () => {
  const e = [
    { local_date: '2026-12-19', metric_key: 'steps' }, { local_date: '2026-12-19', metric_key: 'steps' },
    { local_date: '2026-12-18', metric_key: 'steps' }, { local_date: '2026-12-18', metric_key: 'sleep_hours' },
  ]
  const s = dayStrip('2026-12-19', e, 2)
  assert.deepEqual(s[6], { d: '2026-12-19', logged: 1, of: 2, state: 'some' })
  assert.deepEqual(s[5], { d: '2026-12-18', logged: 2, of: 2, state: 'all' })
})

test('the question about the coach’s meals counts only on days it applies', () => {
  const e = [{ local_date: '2026-12-19', metric_key: 'steps' }, { local_date: '2026-12-18', metric_key: 'steps' }, { local_date: '2026-12-17', metric_key: 'steps' }]
  const s = dayStrip('2026-12-19', e, 1, [{ date: '2026-12-19', asked: true, answer: null }, { date: '2026-12-18', asked: true, answer: { adhered: false } }, { date: '2026-12-17', asked: false, answer: null }])
  assert.deepEqual(s.slice(4).map((x) => [x.logged, x.of, x.state]), [[1, 1, 'all'], [2, 2, 'all'], [1, 2, 'some']])
})

test('nothing tracked never counts as complete', () => {
  assert.equal(dayStrip('2026-12-19', [], 0)[6]!.state, 'none')
})
