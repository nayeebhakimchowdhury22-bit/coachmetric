'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { isoDate, uuid } from '@/lib/app/context'
import { COMMENT_MAX, FOODS_MAX, MAX_MEALS, type PlanMeal } from '@/lib/app/meal-plan'

type R = { ok: true } | { ok: false; error: string }
const dayType = z.enum(['training', 'rest'])
const g = (max: number) => z.number().min(0).max(max)
const mealsSchema = z.array(z.strictObject({ foods: z.string().trim().max(FOODS_MAX).nullable(), protein_g: g(500), carbs_g: g(800), fat_g: g(400), kcal: z.number().int().min(0).max(5000) })).max(MAX_MEALS)

// The coach saves the meals for one kind of day, from today. No meals removes that day's plan.
export async function saveMealPlan(ws: string, client: string, type: string, meals: PlanMeal[]): Promise<R> {
  const p = z.object({ ws: uuid, client: uuid, type: dayType, meals: mealsSchema }).safeParse({ ws, client, type, meals })
  if (!p.success) return { ok: false, error: friendlyError('meal_plan_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_meal_plan', { client, p_day_type: p.data.type, p_meals: p.data.meals })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}/nutrition`, 'layout')
  return { ok: true }
}

// The client's Yes or No for each meal of one day, with an optional comment.
export async function saveMealAnswer(ws: string, date: string, type: string, kept: boolean[], comment: string): Promise<R> {
  const p = z.object({ ws: uuid, date: isoDate, type: dayType, kept: z.array(z.boolean()).min(1).max(MAX_MEALS) }).safeParse({ ws, date, type, kept })
  if (!p.success || typeof comment !== 'string') return { ok: false, error: friendlyError('adherence_invalid') }
  if (comment.length > COMMENT_MAX) return { ok: false, error: `Keep the comment to ${COMMENT_MAX.toLocaleString('en-GB')} characters.` }
  const supabase = await userClient()
  const { error } = await supabase.rpc('save_meal_adherence', { ws, p_date: date, p_day_type: p.data.type, p_kept: p.data.kept, p_comment: comment.trim() || null })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${ws}`); revalidatePath(`/c/${ws}/nutrition`)
  return { ok: true }
}
