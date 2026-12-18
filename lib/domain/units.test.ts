import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toKg, fromKg, formatMetric } from './units.ts'

test('pounds convert to kilograms and back within a tenth', () => {
  assert.equal(toKg(150, 'imperial'), 68)
  assert.equal(fromKg(68, 'imperial'), 149.9)
  assert.equal(toKg(70.25, 'metric'), 70.3)
  assert.equal(fromKg(70.3, 'metric'), 70.3)
})

test('missing is shown as a dash and a measured zero as zero', () => {
  assert.equal(formatMetric('steps', null, 'metric'), '–')
  assert.equal(formatMetric('steps', 0, 'metric'), '0')
  assert.equal(formatMetric('steps', 12345, 'metric'), '12,345')
  assert.equal(formatMetric('weight', 70, 'imperial'), '154.3 lb')
  assert.equal(formatMetric('sleep_hours', 7.25, 'metric'), '7.3 h')
})
