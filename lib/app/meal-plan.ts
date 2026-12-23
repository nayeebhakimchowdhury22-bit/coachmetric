import { optionalNumber } from './nutrition.ts'

// Nutrition Planning, pure: the coach's meals for training and non-training days, and which of the two a date is.

export type DayType = 'training' | 'rest'
export type PlanMeal = { foods: string | null; protein_g: number; carbs_g: number; fat_g: number; kcal: number }
export type MealPlan = { day_type: DayType; meals: PlanMeal[]; starts_on: string; ends_on: string | null }
export type MealAnswer = { local_date: string; day_type: DayType; adhered: boolean; comment: string | null; meals: PlanMeal[]
  meals_kept: boolean[] | null } // one per meal, and `adhered` is "every meal"; null on older answers, given for the whole day
export type DraftMeal = { foods: string; protein: string; carbs: string; fat: string; kcal: string; auto: boolean }

export const DAY_TYPES: DayType[] = ['training', 'rest']
export const DAY_LABEL: Record<DayType, string> = { training: 'Training day', rest: 'Non-training day' }
export const MAX_MEALS = 12
export const FOODS_MAX = 500
export const COMMENT_MAX = 1000
export const PLAN_COLS = 'day_type, meals, starts_on, ends_on'
export const ANSWER_COLS = 'local_date, day_type, adhered, meals_kept, comment, meals'

// 4 kcal per gram of protein and carbs, 9 per gram of fat.
export const kcalFrom = (protein: number, carbs: number, fat: number) => Math.round(protein * 4 + carbs * 4 + fat * 9)

export function planTotals(meals: PlanMeal[]) {
  const sum = (k: 'protein_g' | 'carbs_g' | 'fat_g' | 'kcal') => Math.round(meals.reduce((a, m) => a + m[k], 0) * 10) / 10
  return { protein_g: sum('protein_g'), carbs_g: sum('carbs_g'), fat_g: sum('fat_g'), kcal: sum('kcal') }
}

export const blankMeal = (): DraftMeal => ({ foods: '', protein: '', carbs: '', fat: '', kcal: '', auto: true })
export const toDraftMeal = (m: PlanMeal): DraftMeal => ({ foods: m.foods ?? '', protein: String(m.protein_g), carbs: String(m.carbs_g), fat: String(m.fat_g),
  kcal: String(m.kcal), auto: m.kcal === kcalFrom(m.protein_g, m.carbs_g, m.fat_g) })

const LIMITS = { protein: 500, carbs: 800, fat: 400, kcal: 5000 } as const
export type DraftField = keyof typeof LIMITS

// The calories worked out from what is typed so far, or null until protein, carbs and fat are all there.
export function autoKcal(d: DraftMeal): number | null {
  const [p, c, f] = [optionalNumber(d.protein, LIMITS.protein), optionalNumber(d.carbs, LIMITS.carbs), optionalNumber(d.fat, LIMITS.fat)]
  return typeof p === 'number' && typeof c === 'number' && typeof f === 'number' ? kcalFrom(p, c, f) : null
}

// Checks one meal. The first problem is named with its box, so the page can point at it.
export function readMeal(d: DraftMeal, n: number): { ok: true; meal: PlanMeal } | { ok: false; field: DraftField | 'foods'; error: string } {
  const name = `Meal ${n}`
  if (d.foods.trim().length > FOODS_MAX) return { ok: false, field: 'foods', error: `${name}: keep the food to ${FOODS_MAX} characters.` }
  const got: Partial<Record<DraftField, number>> = {}
  for (const k of ['protein', 'carbs', 'fat'] as const) {
    const v = optionalNumber(d[k], LIMITS[k])
    if (v === null) return { ok: false, field: k, error: `${name}: enter the ${k} in grams (0 is fine).` }
    if (v === 'invalid') return { ok: false, field: k, error: `${name}: ${k} should be from 0 to ${LIMITS[k]} g.` }
    got[k] = v
  }
  const auto = kcalFrom(got.protein!, got.carbs!, got.fat!)
  const typed = d.auto ? null : optionalNumber(d.kcal, LIMITS.kcal, true)
  const kcal = typed === null ? auto : typed
  if (kcal === 'invalid' || kcal > LIMITS.kcal) return { ok: false, field: 'kcal', error: `${name}: calories should be a whole number up to 5,000.` }
  return { ok: true, meal: { foods: d.foods.trim() || null, protein_g: got.protein!, carbs_g: got.carbs!, fat_g: got.fat!, kcal } }
}

export const planOn = (plans: MealPlan[], type: DayType, date: string) =>
  plans.find((p) => p.day_type === type && p.starts_on <= date && (p.ends_on === null || p.ends_on >= date)) ?? null

// Whether a date is a training day. A workout logged or a session planned for it says yes. When the client's sessions
// are on their calendar, any other day is a non-training day. Otherwise nobody can tell yet, unless the coach only set
// meals for one kind of day; then the client chooses.
export function dayTypeOn(date: string, s: { trained: Set<string>; planned: Set<string>; usesCalendar: boolean }, plans: MealPlan[]): DayType | null {
  if (s.trained.has(date) || s.planned.has(date)) return 'training'
  if (s.usesCalendar) return 'rest'
  const set = DAY_TYPES.filter((t) => planOn(plans, t, date))
  return set.length === 1 ? set[0]! : null
}

// Everything the client's screens need about one date.
export type MealDay = {
  date: string
  plans: Record<DayType, PlanMeal[] | null> // the meals set for each kind of day on that date
  type: DayType | null // answered, else worked out; null when the client has to say
  answer: Omit<MealAnswer, 'local_date'> | null
  asked: boolean // the question counts towards the day's log
}
export function mealDay(date: string, plans: MealPlan[], answers: MealAnswer[], signals: Parameters<typeof dayTypeOn>[1]): MealDay {
  const a = answers.find((x) => x.local_date === date) ?? null
  const on: MealDay['plans'] = { training: planOn(plans, 'training', date)?.meals ?? null, rest: planOn(plans, 'rest', date)?.meals ?? null }
  // An answer stays about the meals it was given for, even after the plan changes.
  if (a) on[a.day_type] = a.meals
  const type = a?.day_type ?? dayTypeOn(date, signals, plans)
  return { date, plans: on, type, answer: a ? { day_type: a.day_type, adhered: a.adhered, comment: a.comment, meals: a.meals, meals_kept: a.meals_kept } : null,
    asked: !!a || (type === null ? !!(on.training || on.rest) : !!on[type]) }
}

// An answer in a word or two: "3 of 4" meals, or Yes or No when it was about one meal or the whole day.
export const answerText = (a: Pick<MealAnswer, 'adhered' | 'meals_kept'>) =>
  a.meals_kept && a.meals_kept.length > 1 ? `${a.meals_kept.filter(Boolean).length} of ${a.meals_kept.length}` : a.adhered ? 'Yes' : 'No'

// Several days together. A whole-day No doesn't say which meals were missed, so those days are counted on their own
// and never guessed at as meals.
export function mealTally(answers: Pick<MealAnswer, 'adhered' | 'meals_kept'>[]) {
  const kept = answers.flatMap((a) => a.meals_kept ?? []), whole = answers.filter((a) => !a.meals_kept)
  const t = { yes: kept.filter(Boolean).length, of: kept.length, wholeYes: whole.filter((a) => a.adhered).length, whole: whole.length }
  const parts = [t.of ? `${t.yes} of ${mealCount(t.of)}` : '', t.whole ? `Yes on ${t.wholeYes} of ${t.whole} whole-day ${t.whole === 1 ? 'answer' : 'answers'}` : '']
  return { ...t, text: parts.filter(Boolean).join(', ') }
}

export const mealCount = (n: number) => `${n} ${n === 1 ? 'meal' : 'meals'}`
export const grams = (n: number) => `${n.toLocaleString('en-GB', { maximumFractionDigits: 1 })} g`
