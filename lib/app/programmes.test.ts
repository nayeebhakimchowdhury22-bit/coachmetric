import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionTone, sessionMinutes, totalSets, focusOf, parseFilter, matchesFilter } from './programmes.ts'

test('sessions take colours in order and wrap', () => {
  assert.equal(sessionTone(0), 'emerald')
  assert.equal(sessionTone(1), 'blue')
  assert.equal(sessionTone(7), 'emerald')
})

test('session length is a rounded estimate from sets and rest', () => {
  assert.equal(sessionMinutes([]), 0)
  // 3 sets: 120 s work + 2 rests of 150 s = 420 s, about 5 min
  assert.equal(sessionMinutes([{ sets: 3, rest_seconds: 150 }]), 5)
  // 5 exercises x 3 sets with 2 min rest: 5 * (120 + 240) = 1800 s = 30 min
  assert.equal(sessionMinutes(Array.from({ length: 5 }, () => ({ sets: 3, rest_seconds: 120 }))), 30)
  // no rest set counts as 90 s; blank sets count as none
  assert.equal(sessionMinutes([{ sets: 4, rest_seconds: null }, { sets: NaN }]), 5)
  assert.equal(totalSets([{ sets: 3 }, { sets: 4 }, { sets: NaN }]), 7)
})

test('focus lists the most worked muscle groups by sets', () => {
  assert.deepEqual(focusOf([
    { sets: 3, muscle_group: 'chest' }, { sets: 4, muscle_group: 'legs' }, { sets: 3, muscle_group: 'Quads' }, { sets: 2, muscle_group: 'back' }, { sets: 3, muscle_group: null },
  ]), ['legs', 'chest', 'back'])
  assert.deepEqual(focusOf([{ sets: 1, muscle_group: 'chest' }, { sets: 1, muscle_group: 'back' }], 1), ['back'])
})

test('list filters', () => {
  assert.equal(parseFilter('live'), 'live')
  assert.equal(parseFilter('nope'), 'all')
  assert.equal(parseFilter(undefined), 'all')
  const p = { live: true, draft: false, clients: 0 }
  assert.ok(matchesFilter(p, 'live') && !matchesFilter(p, 'draft') && matchesFilter(p, 'unassigned') && matchesFilter(p, 'all'))
})
