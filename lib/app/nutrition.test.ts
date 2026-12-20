import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayTotals, byTime, totalText, missingText, optionalNumber, type Meal } from './nutrition.ts'

const m = (eaten_at: string, kcal: number | null, protein_g: number | null = null, name = 'Meal'): Meal =>
  ({ id: eaten_at, local_date: '2026-12-20', eaten_at, name, kcal, protein_g, carbs_g: null, fat_g: null, note: null, coach_note: null, coach_noted_at: null, has_photo: false })

test('a meal without numbers is counted as missing, never as zero', () => {
  const t = dayTotals([m('08:00', 400, 20), m('13:00', null)], { kcal: 2000, protein_g: 150, carbs_g: null, fat_g: null })
  assert.equal(t.kcal.sum, 400); assert.equal(t.kcal.missing, 1); assert.equal(t.kcal.pct, 0.2)
  assert.equal(missingText(t.kcal, 'calories'), '1 meal has no calories logged')
  assert.equal(t.carbs_g.sum, null); assert.equal(totalText(t.carbs_g, 'g'), 'Not logged')
})

test('no meals means no totals, and no target means no percentage', () => {
  const t = dayTotals([], null)
  assert.equal(t.meals, 0); assert.equal(t.kcal.sum, null); assert.equal(t.kcal.pct, null)
  assert.equal(missingText(t.kcal, 'calories'), null)
  assert.equal(totalText(dayTotals([m('08:00', 1240)], null).kcal, 'kcal'), '1,240 kcal')
  assert.equal(totalText(dayTotals([m('08:00', 1240)], { kcal: 2000, protein_g: null, carbs_g: null, fat_g: null }).kcal, 'kcal'), '1,240 of 2,000 kcal')
})

test('meals are listed in the order they were eaten', () => {
  assert.deepEqual(byTime([m('19:00', 1), m('07:30', 1), m('12:15', 1)]).map((x) => x.eaten_at), ['07:30', '12:15', '19:00'])
})

test('form numbers: empty is not logged, bad input is refused', () => {
  assert.equal(optionalNumber('', 5000, true), null)
  assert.equal(optionalNumber(' 420 ', 5000, true), 420)
  assert.equal(optionalNumber('12,5', 500), 12.5)
  assert.equal(optionalNumber('-1', 500), 'invalid')
  assert.equal(optionalNumber('4.5', 5000, true), 'invalid')
  assert.equal(optionalNumber('9000', 5000, true), 'invalid')
})
