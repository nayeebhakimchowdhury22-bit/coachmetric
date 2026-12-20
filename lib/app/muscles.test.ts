import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveMuscle, targetsOf, searchLibrary, toggleMuscle, selectionTitle, parseQuery, queryString, mappingReport, classifyWord,
  MUSCLE_DEFS, type LibraryItem,
} from './muscles.ts'
import { ANATOMY } from './anatomy.ts'

const it = (o: Partial<LibraryItem>): LibraryItem => ({ id: o.name ?? 'x', name: 'X', aliases: [], equipment: 'dumbbell', equipment_detail: null, level: 'Beginner',
  category: 'Strength', target: null, muscle_group: 'chest', animated: false, own: false, ...o })

test('aliases resolve to one stable id; broad and ambiguous words do not', () => {
  assert.equal(resolveMuscle('pecs'), 'chest')
  assert.equal(resolveMuscle('Chest'), 'chest')
  assert.equal(resolveMuscle('Middle Back'), 'middle_back')
  assert.equal(resolveMuscle('Rhomboids'), 'middle_back')
  assert.equal(resolveMuscle('Lower back'), 'lower_back')
  assert.equal(resolveMuscle('Quads'), 'quads')
  assert.equal(resolveMuscle('Cardiovascular System'), null)
  assert.equal(resolveMuscle('Full Body'), null)
  assert.equal(resolveMuscle('Back'), null)
  assert.equal(classifyWord('Back'), 'ambiguous')
  assert.equal(classifyWord('Cardiovascular System'), 'broad')
  assert.equal(classifyWord('Plantar fascia'), 'unknown')
})

test('the first target is primary, the rest secondary; nothing is promoted', () => {
  assert.deepEqual(targetsOf({ target: 'Chest, Shoulders, Triceps' }), { primary: 'chest', secondary: ['shoulders', 'triceps'], unmapped: [] })
  assert.deepEqual(targetsOf({ target: 'Cardiovascular System, Quads' }), { primary: null, secondary: ['quads'], unmapped: ['Cardiovascular System'] })
  assert.deepEqual(targetsOf({ target: 'Lats, Middle Back, Rhomboids' }), { primary: 'lats', secondary: ['middle_back'], unmapped: [] })
  // Original built-ins: one-region groups map, the rest stay unmapped.
  assert.equal(targetsOf({ target: null, muscle_group: 'triceps' }).primary, 'triceps')
  assert.deepEqual(targetsOf({ target: null, muscle_group: 'legs' }), { primary: null, secondary: [], unmapped: ['legs'] })
})

const lib = [
  it({ id: 'a', name: 'Dumbbell bench press', target: 'Chest, Triceps' }),
  it({ id: 'b', name: 'Barbell bench press', equipment: 'barbell', target: 'Chest, Shoulders, Triceps', level: 'Intermediate' }),
  it({ id: 'c', name: 'Close-grip push-up', equipment: 'bodyweight', target: 'Triceps, Chest' }),
  it({ id: 'd', name: 'Lat pulldown', equipment: 'cable', target: 'Lats, Biceps' }),
  it({ id: 'e', name: 'Burpee', equipment: 'bodyweight', target: 'Full Body' }),
  it({ id: 'f', name: 'Back extension', equipment: 'machine', target: null, muscle_group: 'back' }),
]

test('no selection browses everything, sorted by name', () => {
  assert.equal(searchLibrary(lib, { muscles: [], q: '', equipment: [], level: '', targeting: 'any' }).length, lib.length)
})

test('chest finds primary matches first, then labelled secondary ones', () => {
  const hits = searchLibrary(lib, { muscles: ['chest'], q: '', equipment: [], level: '', targeting: 'any' })
  assert.deepEqual(hits.map((h) => [h.item.id, h.match]), [['b', 'primary'], ['a', 'primary'], ['c', 'secondary']])
  const prim = searchLibrary(lib, { muscles: ['chest'], q: '', equipment: [], level: '', targeting: 'primary' })
  assert.deepEqual(prim.map((h) => h.item.id), ['b', 'a'])
})

test('filters combine: chest + dumbbells, level, search', () => {
  assert.deepEqual(searchLibrary(lib, { muscles: ['chest'], q: '', equipment: ['dumbbell'], level: '', targeting: 'any' }).map((h) => h.item.id), ['a'])
  assert.deepEqual(searchLibrary(lib, { muscles: ['chest'], q: '', equipment: [], level: 'Intermediate', targeting: 'any' }).map((h) => h.item.id), ['b'])
  assert.deepEqual(searchLibrary(lib, { muscles: [], q: 'BENCH', equipment: [], level: '', targeting: 'any' }).map((h) => h.item.id), ['b', 'a'])
  assert.equal(searchLibrary(lib, { muscles: ['calves'], q: '', equipment: [], level: '', targeting: 'any' }).length, 0)
})

test('multi-select matches ANY group, once each', () => {
  const hits = searchLibrary(lib, { muscles: ['chest', 'triceps'], q: '', equipment: [], level: '', targeting: 'any' })
  assert.deepEqual(hits.map((h) => h.item.id).sort(), ['a', 'b', 'c'])
  assert.ok(hits.every((h) => h.match === 'primary'))
})

test('unmapped exercises stay findable by search', () => {
  assert.deepEqual(searchLibrary(lib, { muscles: [], q: 'extension', equipment: [], level: '', targeting: 'any' }).map((h) => h.item.id), ['f'])
})

test('single mode replaces and clears on a second tap; multi mode toggles', () => {
  assert.deepEqual(toggleMuscle([], 'chest', false), ['chest'])
  assert.deepEqual(toggleMuscle(['chest'], 'lats', false), ['lats'])
  assert.deepEqual(toggleMuscle(['chest'], 'chest', false), [])
  assert.deepEqual(toggleMuscle(['chest'], 'lats', true), ['chest', 'lats'])
  assert.deepEqual(toggleMuscle(['chest', 'lats'], 'chest', true), ['lats'])
})

test('titles and URL state round-trip', () => {
  assert.equal(selectionTitle(['chest']), 'Chest exercises')
  assert.equal(selectionTitle(['chest', 'lats', 'glutes']), 'Chest, lats and glutes exercises')
  assert.equal(selectionTitle([]), 'All exercises')
  const s = parseQuery({ m: 'chest,nonsense', eq: 'dumbbell,spaceship', lvl: 'Advanced', t: 'primary', v: 'back', q: 'press' })
  assert.deepEqual(s, { muscles: ['chest'], q: 'press', equipment: ['dumbbell'], level: 'Advanced', targeting: 'primary', multi: false, view: 'back' })
  assert.deepEqual(parseQuery(Object.fromEntries(new URLSearchParams(queryString(s).slice(1)))), s)
  assert.equal(parseQuery({ m: 'chest,lats' }).multi, true)
})

test('the report separates ambiguous, broad and unknown words', () => {
  const r = mappingReport([{ target: 'Back' }, { target: 'Full Body' }, { target: 'Chest' }, { target: 'Plantar Fascia' }, { muscle_group: 'legs' }])
  assert.equal(r.total, 5); assert.equal(r.mapped, 1)
  assert.deepEqual([...r.ambiguous], [['Back', 1], ['legs', 1]])
  assert.deepEqual([...r.broad], [['Full Body', 1]])
  assert.deepEqual([...r.unknown], [['Plantar Fascia', 1]])
})

test('every muscle is drawn in each view it claims, and nothing else is drawn', () => {
  for (const m of MUSCLE_DEFS) for (const v of ['front', 'back'] as const) {
    const drawn = ANATOMY[v].regions.some((r) => r.muscle === m.id)
    assert.equal(drawn, m.views.includes(v), `${m.id} ${v}`)
  }
})
