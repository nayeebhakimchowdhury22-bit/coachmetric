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

export function dayTotals(meals: Pick<Meal, NutrientKey>[], targets: Targets | null): Record<NutrientKey, Total> & { meals: number } {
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

// ---------- a run of days ----------
// One client's intake for each day, from the meals they logged here or their MyFitnessPal export. A day that came from
// MyFitnessPal uses only that, so food logged in both places is never counted twice.
export type Intake = Record<NutrientKey, number | null> & { source: 'log' | 'mfp' }
type FoodRow = { local_date: string } & Record<NutrientKey, number | string | null>
export const NUTRIENTS: { key: NutrientKey; label: string; unit: string }[] = [{ key: 'kcal', label: 'Calories', unit: 'kcal' }, ...MACROS.map((m) => ({ ...m, unit: 'g' }))]

export function intakeDays(logged: FoodRow[], imported: FoodRow[]): Map<string, Intake> {
  const out = new Map<string, Intake>()
  const add = (rows: FoodRow[], source: Intake['source']) => {
    for (const r of rows) {
      const d = out.get(r.local_date) ?? { kcal: null, protein_g: null, carbs_g: null, fat_g: null, source }
      for (const { key } of NUTRIENTS) if (r[key] !== null && r[key] !== undefined) d[key] = Math.round(((d[key] ?? 0) + Number(r[key])) * 10) / 10
      out.set(r.local_date, d)
    }
  }
  add(imported, 'mfp')
  const fromMfp = new Set(out.keys())
  add(logged.filter((r) => !fromMfp.has(r.local_date)), 'log')
  return out
}

export type TargetSpan = { starts_on: string; ends_on: string | null } & Record<NutrientKey, number | string | null>
export const targetOn = (targets: TargetSpan[], key: NutrientKey, day: string): number | null => {
  const t = targets.find((x) => x.starts_on <= day && (!x.ends_on || x.ends_on >= day))?.[key]
  return t === null || t === undefined ? null : Number(t)
}

// The period in figures: the average of the days with something logged, how close to target, and where calories came from.
export function intakeSummary(days: Map<string, Intake>, targets: TargetSpan[], dates: string[]) {
  const got = dates.flatMap((d) => (days.has(d) ? [{ d, x: days.get(d)! }] : []))
  const mean = (key: NutrientKey) => { const v = got.map((g) => g.x[key]).filter((n): n is number => n !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
  const near = (key: NutrientKey, ok: (v: number, t: number) => boolean) => {
    const c = got.flatMap((g) => { const t = targetOn(targets, key, g.d), v = g.x[key]; return t && v !== null ? [ok(v, t)] : [] })
    return { hit: c.filter(Boolean).length, of: c.length }
  }
  const avg = { kcal: mean('kcal'), protein_g: mean('protein_g'), carbs_g: mean('carbs_g'), fat_g: mean('fat_g') }
  const e = [(avg.protein_g ?? 0) * 4, (avg.carbs_g ?? 0) * 4, (avg.fat_g ?? 0) * 9], total = e[0]! + e[1]! + e[2]!
  const split = total > 0 && avg.protein_g !== null && avg.carbs_g !== null && avg.fat_g !== null
    ? { protein: Math.round((e[0]! / total) * 100), carbs: Math.round((e[1]! / total) * 100), fat: 100 - Math.round((e[0]! / total) * 100) - Math.round((e[1]! / total) * 100) } : null
  return { days: got.length, of: dates.length, mfp: got.filter((g) => g.x.source === 'mfp').length, avg, split,
    // Calories within 10% either way; protein at least 90% of its target.
    kcalHit: near('kcal', (v, t) => Math.abs(v - t) <= t * 0.1), proteinHit: near('protein_g', (v, t) => v >= t * 0.9) }
}
