import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toStoredKg, fromStoredKg, restText, effortText, rxParts, rxFacts, move, starterSessions, UPPER_LOWER, usableDraft, nextSession } from './plan.ts'

test('pounds are stored as kilograms and survive the round trip', () => {
  assert.equal(toStoredKg(135, 'lb'), 61.23)
  assert.equal(fromStoredKg(61.23, 'lb'), 135)
  assert.equal(toStoredKg(62.5, 'kg'), 62.5)
  assert.equal(fromStoredKg(62.5, 'kg'), 62.5)
  assert.equal(fromStoredKg(toStoredKg(225, 'lb'), 'lb'), 225)
})

test('a prescription reads in plain words', () => {
  assert.equal(restText(45), '45 s'); assert.equal(restText(60), '1 min'); assert.equal(restText(90), '90 s'); assert.equal(restText(120), '2 min'); assert.equal(restText(150), '2 min 30 s')
  assert.equal(effortText('rpe', 8.5), 'RPE 8.5'); assert.equal(effortText('rir', 1), '1 rep in reserve'); assert.equal(effortText(null, null), null)
  assert.deepEqual(rxParts({ sets: 3, rep_low: 6, rep_high: 8, start_kg: 61.23, load_unit: 'lb', effort_kind: 'rir', effort: 2, rest_seconds: 120, tempo: '3-1-X-0' }),
    ['3 × 6–8 reps', '135 lb', '2 reps in reserve', 'rest 2 min', 'tempo 3-1-X-0'])
  assert.deepEqual(rxParts({ sets: 2, rep_low: 10, rep_high: 10, start_kg: null, load_unit: 'kg', effort_kind: null, effort: null, rest_seconds: null, tempo: null }), ['2 × 10 reps'])
})

test('moving an item up or down stops at the ends', () => {
  assert.deepEqual(move(['a', 'b', 'c'], 1, -1), ['b', 'a', 'c'])
  assert.deepEqual(move(['a', 'b', 'c'], 1, 1), ['a', 'c', 'b'])
  const same = ['a', 'b']
  assert.equal(move(same, 0, -1), same); assert.equal(move(same, 1, 1), same)
})

test('the upper/lower starter has four sessions and uses the coach copy of an exercise', () => {
  const names = [...new Set(UPPER_LOWER.flatMap((s) => s.exercises.flatMap((e) => [e.name, ...(e.alternatives ?? [])])))]
  const lib = names.map((n, i) => ({ id: `b${i}`, name: n, workspace_id: null }))
  lib.push({ id: 'mine', name: 'bench press', workspace_id: 'ws' } as never)
  const s = starterSessions(lib)
  assert.deepEqual(s.map((x) => x.name), ['Upper A', 'Lower A', 'Upper B', 'Lower B'])
  assert.equal(s[0].exercises[0].exercise_id, 'mine')
  assert.ok(s.every((x) => x.exercises.length === 5 && x.exercises.every((e) => e.alternatives.length <= 2 && !e.alternatives.includes(e.exercise_id))))
  // Alternatives never repeat an exercise from the same session, so a swap cannot collide with a prescribed one.
  for (const x of s) { const ids = new Set(x.exercises.map((e) => e.exercise_id)); assert.ok(x.exercises.every((e) => e.alternatives.every((a) => !ids.has(a)))) }
  // A missing exercise is left out instead of breaking the template.
  assert.equal(starterSessions(lib.filter((x) => x.name !== 'Deadlift'))[3].exercises.length, 4)
})

test('a kept workout is resumed only when it is recent and still fits the session', () => {
  const slots = [{ exercise_id: 'a', alternatives: ['z'] }, { exercise_id: 'b', alternatives: [] }]
  const now = Date.parse('2026-12-19T10:00:00Z')
  const d = (o = {}) => JSON.stringify({ v: 1, savedAt: '2026-12-19T09:00:00Z', rows: [{ slot: 'a', set_number: 1, kg: '50', reps: '8' }], swaps: { a: 'z' }, ...o })
  assert.equal(usableDraft(d(), now, slots)?.swaps.a, 'z')
  assert.equal(usableDraft(null, now, slots), null)
  assert.equal(usableDraft('{bad', now, slots), null)
  assert.equal(usableDraft(d({ savedAt: '2026-12-18T20:00:00Z' }), now, slots), null) // older than 12 hours
  assert.equal(usableDraft(d({ rows: [{ slot: 'gone', set_number: 1, kg: '', reps: '' }] }), now, slots), null)
  assert.equal(usableDraft(d({ swaps: { b: 'z' } }), now, slots), null)
})

test('home opens the session after the last one logged, wrapping round', () => {
  const s = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.equal(nextSession(s, null)?.id, 'a'); assert.equal(nextSession(s, 'a')?.id, 'b'); assert.equal(nextSession(s, 'c')?.id, 'a')
  assert.equal(nextSession(s, 'gone')?.id, 'a'); assert.equal(nextSession([], 'a'), null)
})

test('a prescription also splits into labelled tiles for the client workout page', () => {
  assert.deepEqual(rxFacts({ sets: 3, rep_low: 8, rep_high: 10, start_kg: null, load_unit: 'kg', effort_kind: 'rpe', effort: 7.5, rest_seconds: 120, tempo: '3-0-1-0' }), [
    { key: 'sets', label: 'Sets', value: '3 × 8–10' }, { key: 'effort', label: 'Effort', value: 'RPE 7.5' },
    { key: 'rest', label: 'Rest', value: '2 min' }, { key: 'tempo', label: 'Tempo', value: '3-0-1-0' },
  ])
  assert.deepEqual(rxFacts({ sets: 2, rep_low: 10, rep_high: 10, start_kg: 20, load_unit: 'kg', effort_kind: null, effort: null, rest_seconds: null, tempo: null }),
    [{ key: 'sets', label: 'Sets', value: '2 × 10' }, { key: 'load', label: 'Load', value: '20 kg' }])
})
