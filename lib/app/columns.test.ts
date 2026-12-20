import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPrefs, move, toggle, visibleCols, widthOf, DEFAULT_PREFS, COLUMNS } from './columns.ts'

test('bad or stale preferences fall back to the defaults, name stays first', () => {
  assert.deepEqual(readPrefs(null), DEFAULT_PREFS)
  const p = readPrefs({ order: ['next', 'name', 'bogus', 'next', 'status'], hidden: ['name', 'goal', 7], widths: { status: 9999, last: 10, nope: 200, rate: 'x' } })
  assert.equal(p.order[0], 'name')
  assert.deepEqual(p.order.slice(1, 3), ['next', 'status'])
  assert.equal(p.order.length, COLUMNS.length)
  assert.deepEqual(p.hidden, ['goal'])
  assert.deepEqual(p.widths, { status: 480, last: 100 })
})

test('moving, hiding and widths', () => {
  let p = DEFAULT_PREFS
  assert.equal(move(p, 'name', 1), p)
  assert.equal(move(p, 'status', -1), p) // can't pass the name column
  p = move(p, 'programme', -1)
  assert.deepEqual(p.order.slice(0, 3), ['name', 'programme', 'status'])
  p = toggle(p, 'status')
  assert.ok(!visibleCols(p).includes('status'))
  assert.equal(toggle(p, 'name'), p)
  assert.equal(widthOf(p, 'name'), 240)
})
