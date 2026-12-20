import { test } from 'node:test'
import assert from 'node:assert/strict'
import { howTo } from './howto.ts'

const fam = (name: string, equipment = 'Barbell', category = 'Strength') => howTo({ name, equipment, category }).family

test('specific movements win over the general ones they contain', () => {
  assert.equal(fam('Barbell Romanian Deadlift'), 'Romanian or stiff-leg deadlift')
  assert.equal(fam('Deadlift (Conventional)'), 'deadlift')
  assert.equal(fam('Bulgarian Split Squat', 'Dumbbell'), 'split squat or lunge')
  assert.equal(fam('Back Squat'), 'squat')
  assert.equal(fam('Leg Press', 'Machine'), 'leg press')
  assert.equal(fam('Calf Press On The Leg Press Machine', 'Machine'), 'calf raise')
  assert.equal(fam('Incline Dumbbell Press', 'Dumbbell'), 'bench or chest press')
  assert.equal(fam('Incline Dumbbell Curl', 'Dumbbell'), 'biceps curl')
  assert.equal(fam('Hanging Leg Raise', 'Bodyweight'), 'leg or knee raise')
  assert.equal(fam('Dumbbell Lateral Raise', 'Dumbbell'), 'lateral or front raise')
  assert.equal(fam('Reverse Flyes', 'Dumbbell'), 'face pull or rear-delt raise')
  assert.equal(fam('Lateral Shuffle (Agility Ladder)', 'Agility Ladder', 'Speed & agility'), 'sprint or agility drill')
})

test('stretches and rolling are never read as the muscle they work', () => {
  assert.equal(fam('Hamstring Stretch', 'Bodyweight', 'Mobility'), 'stretch')
  assert.equal(fam('Quadriceps-SMR', 'Foam roller', 'Mobility'), 'foam rolling')
  assert.equal(fam('Ab Roller', 'Ab Wheel', 'Core'), 'ab rollout')
})

test('an unknown name falls back to its category, then to general strength steps', () => {
  assert.equal(fam('Pilates Swan Dive', 'Bodyweight', 'Pilates'), 'Pilates exercise')
  assert.equal(fam('Stationary Bike', 'Machine', 'Cardio'), 'cardio exercise')
  assert.equal(fam('Atlas Stones', 'Other', 'Strength'), 'strength exercise')
})

test('equipment adds one set-up line before the movement steps; bodyweight adds none', () => {
  const cable = howTo({ name: 'Cable Lateral Raise', equipment: 'Cable machine', category: 'Strength' })
  assert.match(cable.steps[0], /pulley/)
  const bw = howTo({ name: 'Push-Up', equipment: 'Bodyweight', category: 'Strength' })
  assert.equal(bw.steps.length, 4)
  assert.ok(bw.cues.length >= 2)
})
