import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bucketise, rolling, niceScale } from './series.ts'

const days = (from: string, vs: (number | null)[]) => vs.map((v, i) => ({ k: new Date(Date.parse(from + 'T12:00:00Z') + i * 86400000).toISOString().slice(0, 10), v }))

test('weekly buckets average recorded days only, and say how many were recorded', () => {
  const pts = days('2026-11-30', [10, null, 20, null, null, null, null, null, null, null, null, null, null, null])
  const b = bucketise(pts, null, 'week', 'mean')
  assert.deepEqual(b.map((x) => [x.k, x.v, x.n, x.size]), [['2026-11-30', 15, 2, 7], ['2026-12-07', null, 0, 7]])
})

test('sums, months, targets and the previous period line up by position', () => {
  const pts = days('2026-11-29', [1, 2, 3]).map((p, i) => ({ ...p, t: i === 0 ? 5 : null }))
  const b = bucketise(pts, [4, null, 6], 'month', 'sum')
  assert.deepEqual(b.map((x) => [x.k, x.v, x.t, x.pv]), [['2026-11-01', 3, 5, 4], ['2026-12-01', 3, null, 6]])
})

test('rolling average needs enough recorded days', () => {
  assert.deepEqual(rolling([1, null, 3, 5, null], 3, 2), [null, null, 2, 4, 4])
})

test('nice scales: bars from zero, lines hug the data', () => {
  assert.deepEqual(niceScale(0, 9300, true), { lo: 0, hi: 10000, ticks: [0, 2500, 5000, 7500, 10000], dp: 0 })
  const s = niceScale(81.2, 83.9, false)
  assert.ok(s.lo <= 81.2 && s.hi >= 83.9 && s.lo > 79 && s.hi < 86)
})
