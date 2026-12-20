import { test } from 'node:test'
import assert from 'node:assert/strict'
import { counts, groupAZ, inView, matches, type CatalogueRow } from './exercises.ts'

const r = (o: Partial<CatalogueRow>): CatalogueRow => ({ id: o.name ?? 'x', name: 'X', aliases: [], muscle_group: 'chest', equipment: 'barbell', source: 'built_in',
  review_status: 'ok', archived_at: null, video_url: null, favourite: false, recent: false, in_plan: false, ...o })
const rows = [
  r({ name: 'Bench press', aliases: ['Flat bench'], favourite: true, in_plan: true }),
  r({ name: 'Back squat', muscle_group: 'legs' }),
  r({ name: 'Sled push', muscle_group: 'legs', equipment: 'other', source: 'workspace', video_url: 'https://example.com/v', review_status: 'needs_review' }),
  r({ name: 'Old move', source: 'workspace', archived_at: '2026-12-01T00:00:00Z' }),
  r({ name: '90/90 stretch', muscle_group: 'mobility' }),
]
const F = { q: '', muscle: '', equipment: '', video: 'any' as const }

test('search covers names and aliases', () => {
  assert.deepEqual(rows.filter((x) => matches(x, { ...F, q: 'flat' })).map((x) => x.name), ['Bench press'])
})
test('archived rows show only in the archived view', () => {
  assert.equal(inView(rows[3]!, 'all'), false); assert.equal(inView(rows[3]!, 'archived'), true); assert.equal(inView(rows[3]!, 'workspace'), false)
})
test('counts follow the filters', () => {
  const c = counts(rows, { ...F, muscle: 'legs' })
  assert.deepEqual([c.all, c.workspace, c.built_in, c.review, c.favourites], [2, 1, 1, 1, 0])
  assert.equal(counts(rows, { ...F, video: 'yes' }).all, 1)
})
test('A to Z groups put non-letters under #', () => {
  assert.deepEqual(groupAZ(rows.filter((x) => !x.archived_at)).map(([k, v]) => [k, v.length]), [['#', 1], ['B', 2], ['S', 1]])
})

test('toneOf maps muscle groups and catalogue targets to a colour family', async () => {
  const { toneOf } = await import('./exercises.ts')
  assert.equal(toneOf('core'), 'core')
  assert.equal(toneOf('Quads'), 'legs')
  assert.equal(toneOf('Middle Back'), 'back')
  assert.equal(toneOf('Lats'), 'back')
  assert.equal(toneOf('Cardiovascular System'), 'cardio')
  assert.equal(toneOf('Full Body'), 'full')
  assert.equal(toneOf('Hip Flexors'), 'mobility')
  assert.equal(toneOf('Rear Delts'), 'shoulders')
  assert.equal(toneOf('Abs'), 'core')
  assert.equal(toneOf('Abductors'), 'legs')
  assert.equal(toneOf('Lateral Deltoid'), 'shoulders')
  assert.equal(toneOf('Lower Back'), 'back')
  assert.equal(toneOf('Something new'), 'full')
})

test('splitTargets and toLines', async () => {
  const { splitTargets, toLines } = await import('./exercises.ts')
  assert.deepEqual(splitTargets('Core, Cardiovascular System, Core'), ['Core', 'Cardiovascular System'])
  assert.deepEqual(splitTargets(null), [])
  assert.deepEqual(toLines('- Brace hard\n- Ribs down\n\n3. Drive up'), ['Brace hard', 'Ribs down', 'Drive up'])
  assert.deepEqual(toLines('Brace hard. Keep ribs down. Drive through the heel.'), ['Brace hard.', 'Keep ribs down.', 'Drive through the heel.'])
  assert.deepEqual(toLines('Keep it slow'), ['Keep it slow'])
  assert.deepEqual(toLines('  '), [])
})
