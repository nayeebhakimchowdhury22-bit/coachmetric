import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogueRow, equipmentFor, frameCsp, frameHtml, kindOf, manifestRow, muscleFor, pressMode } from './motion.ts'

test('catalogue rows keep the exact id and ignore YouTube fields', () => {
  const r = catalogueRow({ exercise_id: 'cm_0123456789abcdef', name: ' Goblet Box Squat ', main_equipment: 'Kettlebell', equipment: 'Kettlebell, Box',
    target: 'Quads, Glutes', category: 'Strength', level: 'Beginner', review: 'Check variation', youtube_url: 'https://www.youtube.com/watch?v=x', video_id: 'abc' })
  assert.deepEqual(r, { exercise_id: 'cm_0123456789abcdef', name: 'Goblet Box Squat', category: 'Strength', level: 'Beginner', target: 'Quads, Glutes',
    muscle_group: 'legs', equipment: 'kettlebell', equipment_detail: 'Kettlebell', flag: 'Check variation' })
  assert.ok(!('video_url' in r!))
})

test('bad ids and over-long names are refused, not guessed', () => {
  assert.equal(catalogueRow({ exercise_id: 'cm_123', name: 'Squat' }), null)
  assert.equal(catalogueRow({ exercise_id: 'CM_0123456789ABCDEF', name: 'Squat' }), null)
  assert.equal(catalogueRow({ exercise_id: 'cm_0123456789abcdef', name: 'x'.repeat(61) }), null)
  assert.equal(catalogueRow({ name: 'Squat' }), null)
  assert.equal(catalogueRow({ exercise_id: 'cm_0123456789abcdef', name: 'Squat', level: 'Expert' })?.level, null)
})

test('coarse muscle group: category first, then the first specific target', () => {
  assert.equal(muscleFor('Mobility', 'Hamstrings'), 'mobility')
  assert.equal(muscleFor('Speed & agility', 'Quads'), 'cardio')
  assert.equal(muscleFor('Strength', 'Full Body, Shoulders'), 'shoulders')
  assert.equal(muscleFor('Strength', 'Middle Back, Biceps'), 'back')
  assert.equal(muscleFor('Strength', 'Triceps'), 'triceps')
  assert.equal(muscleFor('Strength', 'Biceps, Forearms'), 'biceps')
  assert.equal(muscleFor('Strength', 'Forearms'), 'biceps')
  assert.equal(muscleFor('Plyometrics', 'Cardiovascular System, Quads'), 'cardio')
  assert.equal(muscleFor('Strength', 'Full Body'), 'core')
})

test('coarse equipment', () => {
  assert.deepEqual(['Barbell', 'EZ bar', 'Cable machine', 'Smith machine', 'Pull-Up Bar', 'Parallettes / Dip Bars', 'Sandbag', 'Treadmill', 'Resistance band']
    .map(equipmentFor), ['barbell', 'barbell', 'cable', 'machine', 'bodyweight', 'bodyweight', 'other', 'machine', 'other'])
})

test('manifest rows and file detection', () => {
  assert.deepEqual(manifestRow({ exercise_id: 'cm_0123456789abcdef', status: 'unrendered', profile: null }),
    { exercise_id: 'cm_0123456789abcdef', status: 'unrendered', profile: null, gear: null, muscle: null, cue: null, asset: null })
  assert.equal(kindOf([{ exercise_id: 'a', profile: null }]), 'manifest')
  assert.equal(kindOf([{ exercise_id: 'a', main_equipment: 'Ball' }]), 'catalogue')
  assert.equal(kindOf({}), null); assert.equal(kindOf([]), null)
})

test('press profiles use the press renderer with their mode', () => {
  assert.equal(pressMode('press0'), 0); assert.equal(pressMode('press3'), 3); assert.equal(pressMode('pressDown'), null); assert.equal(pressMode('situp'), null)
})

test('the frame document cannot be broken out of', () => {
  const html = frameHtml({ exercise_id: 'cm_0123456789abcdef', name: '<img src=x onerror=alert(1)>', profile: 'situp', gear: 'none', muscle: 'Core',
    cue: '</script><script>alert(1)</script>', vector_js: 'function body(c,t,o){}//</script><script>alert(2)', press_js: 'function draw(c,t,m){}<!--' }, 'N0NCE')
  assert.equal((html.match(/<script nonce/gi) ?? []).length, 1)
  assert.ok(!html.includes('<!--'))
  assert.equal((html.match(/<\/script>/gi) ?? []).length, 1)
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('nonce="N0NCE"'))
  const csp = frameCsp('N0NCE')
  assert.match(csp, /default-src 'none'/); assert.match(csp, /connect-src 'none'/); assert.match(csp, /frame-ancestors 'self'/); assert.match(csp, /sandbox allow-scripts/)
  assert.ok(!/allow-same-origin/.test(csp))
})
