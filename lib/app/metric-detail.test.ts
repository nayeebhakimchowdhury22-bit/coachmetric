import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rolling7, summarise, signed, sourceText, hm, periodOf, type DayPoint } from './metric-detail.ts'

const pt = (d: number, v: number | null, t: number | null = null): DayPoint => ({ d: `2026-12-${String(d).padStart(2, '0')}`, v, src: v === null ? null : 'manual', provider: null, t })

test('the 7-day average needs three entries and never fills a gap with zero', () => {
  assert.deepEqual(rolling7([{ v: 10 }, { v: null }, { v: 20 }]), [null, null, null])
  assert.deepEqual(rolling7([{ v: 10 }, { v: 20 }, { v: 30 }, { v: null }]), [null, null, 20, 20])
})

test('missing days are not counted as zero in the average or the logged count', () => {
  const s = summarise([pt(1, 8000, 8000), pt(2, null, 8000), pt(3, 6000, 8000)], [pt(1, 5000)], { key: 'steps' })
  assert.equal(s.avg, 7000); assert.equal(s.logged, 2); assert.equal(s.days, 3)
  assert.equal(s.change, 2000); assert.equal(s.target, 8000); assert.equal(s.hit, 1)
  assert.equal(s.latest?.v, 6000)
})

test('weight change is the change in its 7-day average across the period', () => {
  const pts = [80, 80.4, 79.8, 80.2, 79.6, 79.4, 79.2].map((v, i) => pt(i + 1, v))
  const s = summarise(pts, [], { key: 'weight' })
  assert.ok(s.change !== null && s.change < 0)
})

test('labels: signed changes, sources, sleep hours, unknown periods fall back to 30 days', () => {
  assert.equal(signed(1250, 0, 'steps'), '+1,250 steps')
  assert.equal(signed(-0.44, 1, 'kg'), '−0.4 kg')
  assert.equal(sourceText({ src: 'confirmed', provider: 'whoop' }, { whoop: 'WHOOP' }), 'From WHOOP, confirmed by you')
  assert.equal(sourceText({ src: null, provider: null }), 'No entry')
  assert.equal(hm(7.4167), '7 h 25 min')
  assert.equal(periodOf('nonsense').k, '30')
})
