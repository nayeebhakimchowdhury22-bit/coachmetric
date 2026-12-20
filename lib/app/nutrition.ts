// Nutrition, pure: one day's meals against the coach's targets. A meal logged without numbers counts as a meal
// but adds nothing to the totals, and the totals say how many meals had no figure, so nothing unlogged ever
// reads as zero. A day with no meals has no totals at all.

export type Meal = {
  id: string; local_date: string; eaten_at: string; name: string
  kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null
  note: string | null; coach_note: string | null; coach_noted_at: string | null; has_photo: boolean
}
// Columns for a meal list; the photo bytes are never selected, only whether there is one.
export const MEAL_COLS = 'id, local_date, eaten_at, name, kcal, protein_g, carbs_g, fat_g, note, coach_note, coach_noted_at, has_photo'
export type Targets = { kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null }
export const MACROS = [
  { key: 'protein_g', label: 'Protein' },
  { key: 'carbs_g', label: 'Carbs' },
  { key: 'fat_g', label: 'Fat' },
] as const
export type NutrientKey = 'kcal' | (typeof MACROS)[number]['key']

export type Total = { sum: number | null; counted: number; missing: number; target: number | null; pct: number | null }

export function dayTotals(meals: Meal[], targets: Targets | null): Record<NutrientKey, Total> & { meals: number } {
  const one = (k: NutrientKey): Total => {
    const vals = meals.map((m) => m[k]).filter((v): v is number => v !== null && v !== undefined)
    const sum = vals.length ? vals.reduce((a, b) => a + Number(b), 0) : null
    const target = targets?.[k] ?? null
    return { sum, counted: vals.length, missing: meals.length - vals.length, target, pct: sum !== null && target ? sum / target : null }
  }
  return { kcal: one('kcal'), protein_g: one('protein_g'), carbs_g: one('carbs_g'), fat_g: one('fat_g'), meals: meals.length }
}

// Meals in the order they were eaten; same time, then by name.
export const byTime = (meals: Meal[]) => [...meals].sort((a, b) => a.eaten_at.localeCompare(b.eaten_at) || a.name.localeCompare(b.name))

export const hhmm = (t: string) => t.slice(0, 5)
export const fmt = (n: number, unit = '') => `${Math.round(n).toLocaleString('en-GB')}${unit}`

// "1,240 of 2,000 kcal", "1,240 kcal", or "Not logged".
export function totalText(t: Total, unit: string): string {
  if (t.sum === null) return 'Not logged'
  return t.target ? `${fmt(t.sum)} of ${fmt(t.target)} ${unit}` : `${fmt(t.sum)} ${unit}`
}

// Meals without a figure, said plainly so a low total isn't mistaken for a low intake.
export function missingText(t: Total, what: string): string | null {
  if (!t.missing || t.counted + t.missing === 0) return null
  return t.missing === 1 ? `1 meal has no ${what} logged` : `${t.missing} meals have no ${what} logged`
}

// Parses an optional number field from a form: empty is "not logged" (null), never zero.
export function optionalNumber(v: unknown, max: number, whole = false): number | null | 'invalid' {
  const s = typeof v === 'string' ? v.trim() : ''
  if (s === '') return null
  const n = Number(s.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n > max || (whole && !Number.isInteger(n))) return 'invalid'
  return whole ? n : Math.round(n * 10) / 10
}
