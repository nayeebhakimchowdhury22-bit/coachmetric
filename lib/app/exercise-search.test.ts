import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findExercises } from './exercise-search.ts'

const L = [
  { name: 'Barbell Bench Press', muscle_group: 'chest' }, { name: 'Bench press', muscle_group: 'chest', aliases: ['Flat bench'] },
  { name: 'Dumbbell Bench Press', muscle_group: 'chest' }, { name: 'Assisted Pull-Up', muscle_group: 'back' }, { name: 'Pull-up', muscle_group: 'back' },
  { name: 'Leg press', muscle_group: 'legs', equipment_detail: 'Sled machine' },
]
const names = (q: string) => findExercises(L, q).map((x) => x.name)

test('nothing typed lists everything in order', () => assert.equal(findExercises(L, '  ').length, L.length))
test('the closest name comes first', () => assert.deepEqual(names('bench press'), ['Bench press', 'Barbell Bench Press', 'Dumbbell Bench Press']))
test('words match in any order, part-typed', () => assert.deepEqual(names('press dumb'), ['Dumbbell Bench Press']))
test('hyphens and spaces do not matter', () => {
  for (const q of ['pullup', 'pull up', 'PULL-UP']) assert.deepEqual(names(q), ['Pull-up', 'Assisted Pull-Up'], q)
})
test('muscle, equipment, other names and short forms work', () => {
  assert.deepEqual(names('back'), ['Assisted Pull-Up', 'Pull-up'])
  assert.deepEqual(names('sled'), ['Leg press'])
  assert.deepEqual(names('flat bench'), ['Bench press'])
  assert.deepEqual(names('db bench'), ['Dumbbell Bench Press'])
})
test('no match is empty', () => assert.deepEqual(names('zzz'), []))
test('a short form in the name is found by the full word', () => {
  assert.equal(findExercises([{ name: 'DB row', muscle_group: 'back' }], 'dumbbell row').length, 1)
})
