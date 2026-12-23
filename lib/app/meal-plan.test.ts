import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerText, autoKcal, blankMeal, dayTypeOn, kcalFrom, mealDay, mealTally, planTotals, readMeal, toDraftMeal, type MealPlan, type PlanMeal } from './meal-plan.ts'

const M = (kcal: number): PlanMeal => ({ foods: null, protein_g: 30, carbs_g: 40.5, fat_g: 10, kcal })
const plan = (day_type: 'training' | 'rest', kcal = 400, starts_on = '2026-12-01', ends_on: string | null = null): MealPlan => ({ day_type, meals: [M(kcal)], starts_on, ends_on })
const none = { trained: new Set<string>(), planned: new Set<string>(), usesCalendar: false }
const D = '2026-12-22'

test('calories come from protein, carbs and fat unless the coach types them', () => {
  assert.equal(kcalFrom(30, 40, 10), 370)
  const d = { ...blankMeal(), protein: '30', carbs: '40', fat: '10' }
  assert.equal(autoKcal(d), 370)
  assert.equal(autoKcal({ ...d, fat: '' }), null)
  const r = readMeal(d, 1), typed = readMeal({ ...d, kcal: '400', auto: false }, 1), cleared = readMeal({ ...d, kcal: '', auto: false }, 1)
  assert.ok(r.ok && r.meal.kcal === 370 && r.meal.foods === null)
  assert.ok(typed.ok && typed.meal.kcal === 400)
  assert.ok(cleared.ok && cleared.meal.kcal === 370)
})

test('a missing or impossible number names the meal and the box', () => {
  const d = { ...blankMeal(), protein: '30', carbs: '40', fat: '10' }
  const bad = (x: Partial<typeof d>) => { const r = readMeal({ ...d, ...x }, 2); assert.ok(!r.ok); return [r.field, r.error] }
  assert.deepEqual(bad({ carbs: ' ' }), ['carbs', 'Meal 2: enter the carbs in grams (0 is fine).'])
  assert.equal(bad({ protein: '-1' })[0], 'protein')
  assert.equal(bad({ kcal: '12.5', auto: false })[0], 'kcal')
  assert.equal(bad({ foods: 'x'.repeat(501) })[0], 'foods')
  assert.ok(readMeal({ ...d, fat: '0' }, 1).ok)
})

test('a saved meal reopens as it was, and knows whether its calories were typed', () => {
  const d = toDraftMeal(M(400)); assert.equal(d.auto, false)
  const r = readMeal(d, 1); assert.ok(r.ok); assert.deepEqual(r.meal, M(400))
  assert.equal(toDraftMeal(M(kcalFrom(30, 40.5, 10))).auto, true)
  assert.deepEqual(planTotals([M(400), M(300)]), { protein_g: 60, carbs_g: 81, fat_g: 20, kcal: 700 })
})

test('training day: a logged workout or a planned session; a used calendar makes the rest non-training', () => {
  const both = [plan('training'), plan('rest')]
  assert.equal(dayTypeOn(D, { ...none, trained: new Set([D]) }, both), 'training')
  assert.equal(dayTypeOn(D, { ...none, planned: new Set([D]), usesCalendar: true }, both), 'training')
  assert.equal(dayTypeOn(D, { ...none, usesCalendar: true }, both), 'rest')
  assert.equal(dayTypeOn(D, none, both), null, 'nobody can tell: the client says')
  assert.equal(dayTypeOn(D, none, [plan('rest')]), 'rest')
})

test('the question counts only on days that had meals', () => {
  assert.equal(mealDay(D, [], [], none).asked, false)
  assert.equal(mealDay(D, [plan('training'), plan('rest')], [], none).asked, true)
  assert.equal(mealDay(D, [plan('training')], [], { ...none, usesCalendar: true }).asked, false, 'a non-training day without meals')
  assert.equal(mealDay('2026-11-30', [plan('training')], [], none).asked, false, 'before the plan started')
})

test('an answer keeps its own meals after the plan changes', () => {
  const plans = [plan('training', 400, '2026-12-01', '2026-12-21'), plan('training', 900, D)]
  assert.equal(mealDay('2026-12-21', plans, [], none).plans.training![0]!.kcal, 400)
  const a = { local_date: D, day_type: 'training' as const, adhered: false, comment: 'Late', meals: [M(555)], meals_kept: [false] }
  const m = mealDay(D, plans, [a], { ...none, usesCalendar: true })
  assert.deepEqual([m.type, m.plans.training![0]!.kcal, m.asked, m.answer?.adhered], ['training', 555, true, false])
})

test('answers read per meal; whole-day answers are counted on their own', () => {
  const each = (...k: boolean[]) => ({ adhered: k.every(Boolean), meals_kept: k }), day = (adhered: boolean) => ({ adhered, meals_kept: null })
  assert.deepEqual([each(true, false, true), each(true, true), each(false), day(true), day(false)].map(answerText), ['2 of 3', '2 of 2', 'No', 'Yes', 'No'])
  assert.deepEqual(mealTally([each(true, false, true), each(true)]), { yes: 3, of: 4, wholeYes: 0, whole: 0, text: '3 of 4 meals' })
  assert.equal(mealTally([each(true, false), day(true), day(false)]).text, '1 of 2 meals, Yes on 1 of 2 whole-day answers')
  assert.equal(mealTally([]).text, '')
})
