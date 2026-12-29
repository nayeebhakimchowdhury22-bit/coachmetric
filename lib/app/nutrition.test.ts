import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayTotals, byTime, missingText, optionalNumber, intakeDays, intakeSummary, targetOn, type Meal } from './nutrition.ts'

const m = (eaten_at: string, kcal: number | null, protein_g: number | null = null, name = 'Meal'): Meal =>
  ({ id: eaten_at, local_date: '2026-12-20', eaten_at, name, kcal, protein_g, carbs_g: null, fat_g: null, note: null, coach_note: null, coach_noted_at: null, has_photo: false })

test('a meal without numbers is counted as missing, never as zero', () => {
  const t = dayTotals([m('08:00', 400, 20), m('13:00', null)], { kcal: 2000, protein_g: 150, carbs_g: null, fat_g: null })
  assert.equal(t.kcal.sum, 400); assert.equal(t.kcal.missing, 1); assert.equal(t.kcal.pct, 0.2)
  assert.equal(missingText(t.kcal, 'calories'), '1 meal has no calories logged')
  assert.equal(t.carbs_g.sum, null);
})

test('no meals means no totals, and no target means no percentage', () => {
  const t = dayTotals([], null)
  assert.equal(t.meals, 0); assert.equal(t.kcal.sum, null); assert.equal(t.kcal.pct, null)
  assert.equal(missingText(t.kcal, 'calories'), null)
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

test('a MyFitnessPal day replaces meals logged here, so nothing counts twice; a blank is never zero', () => {
  const r = (local_date: string, kcal: number | null, protein_g: number | null = null) => ({ local_date, kcal, protein_g, carbs_g: null, fat_g: null })
  const d = intakeDays([r('2026-12-01', 500, 20), r('2026-12-02', 700)], [r('2026-12-01', 900, 40), r('2026-12-01', 1000, 60)])
  assert.deepEqual(d.get('2026-12-01'), { kcal: 1900, protein_g: 100, carbs_g: null, fat_g: null, source: 'mfp' })
  assert.deepEqual([d.get('2026-12-02')!.kcal, d.get('2026-12-02')!.source, d.get('2026-12-02')!.protein_g], [700, 'log', null])
})

test('the summary averages logged days only and compares each day with the target it had', () => {
  const day = (kcal: number, protein_g: number) => ({ kcal, protein_g, carbs_g: 200, fat_g: 60, source: 'mfp' as const })
  const days = new Map([['2026-12-01', day(2100, 150)], ['2026-12-02', day(2500, 100)]])
  const t = [{ starts_on: '2026-12-02', ends_on: null, kcal: 2500, protein_g: 150, carbs_g: null, fat_g: null }, { starts_on: '2026-11-01', ends_on: '2026-12-01', kcal: 2000, protein_g: null, carbs_g: null, fat_g: null }]
  assert.deepEqual([targetOn(t, 'kcal', '2026-12-01'), targetOn(t, 'kcal', '2026-12-02'), targetOn(t, 'fat_g', '2026-12-02')], [2000, 2500, null])
  const s = intakeSummary(days, t, ['2026-12-01', '2026-12-02', '2026-12-03'])
  assert.deepEqual([s.days, s.of, s.mfp, s.avg.kcal, s.avg.protein_g], [2, 3, 2, 2300, 125])
  assert.deepEqual(s.kcalHit, { hit: 2, of: 2 }); assert.deepEqual(s.proteinHit, { hit: 0, of: 1 })
  assert.equal(s.split!.protein + s.split!.carbs + s.split!.fat, 100)
  assert.equal(intakeSummary(new Map(), t, ['2026-12-01']).split, null)
})
