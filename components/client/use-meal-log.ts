'use client'
import { useEffect, useState } from 'react'
import { saveMealAnswer } from '@/app/actions/meal-plan'
import type { DayType, MealDay } from '@/lib/app/meal-plan'

export type MealDraft = { type: DayType | null; yes: boolean | null; comment: string }
export const mealDraft = (d: MealDay): MealDraft => ({ type: d.type, yes: d.answer?.adhered ?? null, comment: d.answer?.comment ?? '' })
export const sameAnswer = (a: MealDraft, b: MealDraft) => a.yes === b.yes && a.comment.trim() === b.comment.trim() && (a.type === b.type || a.yes === null)

// What is missing before an answer can be saved, or null.
export const mealProblem = (day: MealDay, d: MealDraft) =>
  d.type === null ? 'Choose what kind of day it was.' : !day.plans[d.type] ? 'There are no meals to answer about for that kind of day.' : d.yes === null ? 'Choose Yes or No.' : null

// The client's answer about the coach's meals for one date, shared by the phone's editors and the wider form.
// An answer saved here shows at once; the server's own copy replaces it when the page catches up.
export function useMealLog(ws: string, date: string, given: MealDay | null) {
  const [day, setDay] = useState(given)
  useEffect(() => { setDay(given) }, [given])
  const save = async (d: MealDraft): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!day) return { ok: false, error: 'There are no meals to answer about.' }
    const problem = mealProblem(day, d)
    if (problem) return { ok: false, error: problem }
    try {
      const r = await saveMealAnswer(ws, date, d.type!, d.yes!, d.comment)
      if (r.ok) setDay({ ...day, type: d.type, asked: true, answer: { day_type: d.type!, adhered: d.yes!, comment: d.comment.trim() || null, meals: day.plans[d.type!]! } })
      return r
    } catch { return { ok: false, error: 'Not saved. Check your connection and try again.' } }
  }
  const shown = !!day && (day.asked || !!day.plans.training || !!day.plans.rest)
  return { day: shown ? day : null, of: day?.asked ? 1 : 0, done: day?.answer ? 1 : 0, save }
}
export type MealLogState = ReturnType<typeof useMealLog>
