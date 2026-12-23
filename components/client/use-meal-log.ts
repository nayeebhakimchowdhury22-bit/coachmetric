'use client'
import { useEffect, useState } from 'react'
import { saveMealAnswer } from '@/app/actions/meal-plan'
import type { DayType, MealDay } from '@/lib/app/meal-plan'

export type MealDraft = { type: DayType | null; kept: (boolean | null)[]; comment: string } // kept: one per meal, null until chosen

// The Yes or No for each meal of one kind of day, as last saved. An older whole-day Yes was about every meal; a whole-day
// No doesn't say which, so those start empty.
export const keptFor = (day: MealDay, type: DayType | null): MealDraft['kept'] => {
  const meals = type && day.plans[type], a = day.answer
  if (!meals) return []
  return a?.day_type === type ? a.meals_kept ?? meals.map(() => a.adhered || null) : meals.map(() => null)
}
export const mealDraft = (d: MealDay): MealDraft => ({ type: d.type, kept: keptFor(d, d.type), comment: d.answer?.comment ?? '' })
export const sameAnswer = (a: MealDraft, b: MealDraft) => a.comment.trim() === b.comment.trim()
  && ([...a.kept, ...b.kept].every((k) => k === null) || (a.type === b.type && a.kept.join() === b.kept.join()))

// What is missing before an answer can be saved, or null.
export function mealProblem(day: MealDay, d: MealDraft) {
  if (d.type === null) return 'Choose what kind of day it was.'
  if (!day.plans[d.type]) return 'There are no meals to answer about for that kind of day.'
  const missing = d.kept.flatMap((k, i) => (k === null ? [i + 1] : []))
  return !missing.length ? null : missing.length > 1 ? 'Choose Yes or No for each meal.' : `Choose Yes or No for Meal ${missing[0]}.`
}
// Moves to the first meal still without an answer, once the form is usable again.
export const focusMissing = (form: string) => void requestAnimationFrame(() => document.querySelector<HTMLElement>(`${form} .mealq [data-missing] input`)?.focus())

// The client's answer about the coach's meals for one date, shared by the phone's editors and the wider form.
// An answer saved here shows at once; the server's own copy replaces it when the page catches up.
export function useMealLog(ws: string, date: string, given: MealDay | null) {
  const [day, setDay] = useState(given)
  useEffect(() => { setDay(given) }, [given])
  const save = async (d: MealDraft): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!day) return { ok: false, error: 'There are no meals to answer about.' }
    const problem = mealProblem(day, d)
    if (problem) return { ok: false, error: problem }
    const kept = d.kept.map((k) => k === true)
    try {
      const r = await saveMealAnswer(ws, date, d.type!, kept, d.comment)
      if (r.ok) setDay({ ...day, type: d.type, asked: true, answer: { day_type: d.type!, adhered: kept.every(Boolean), meals_kept: kept, comment: d.comment.trim() || null, meals: day.plans[d.type!]! } })
      return r
    } catch { return { ok: false, error: 'Not saved. Check your connection and try again.' } }
  }
  const shown = !!day && (day.asked || !!day.plans.training || !!day.plans.rest)
  return { day: shown ? day : null, of: day?.asked ? 1 : 0, done: day?.answer ? 1 : 0, save }
}
export type MealLogState = ReturnType<typeof useMealLog>
