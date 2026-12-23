import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/lib/domain/dates'
import { ANSWER_COLS, PLAN_COLS, mealDay, type MealAnswer, type MealDay, type MealPlan } from './meal-plan'

// The coach's meals and the client's answers for a run of dates, with the kind of day each one is.
export async function loadMealDays(supabase: SupabaseClient, ws: string, clientId: string, dates: string[]): Promise<MealDay[]> {
  const sorted = [...dates].sort(), from = sorted[0]!, to = sorted[sorted.length - 1]!
  const [plans, answers] = await Promise.all([
    supabase.from('meal_plans').select(PLAN_COLS).eq('client_id', clientId).lte('starts_on', to).or(`ends_on.is.null,ends_on.gte.${from}`).limit(200),
    supabase.from('meal_adherence').select(ANSWER_COLS).eq('client_id', clientId).gte('local_date', from).lte('local_date', to).limit(100),
  ])
  if (plans.error || answers.error) throw new Error('load_failed')
  const p = (plans.data ?? []) as unknown as MealPlan[], a = (answers.data ?? []) as unknown as MealAnswer[]
  // Most clients have no meal plan: then nothing more is read.
  if (!p.length && !a.length) return dates.map((d) => mealDay(d, [], [], { trained: new Set(), planned: new Set(), usesCalendar: false }))
  const [sessions, workouts] = await Promise.all([
    // The week around the dates, so a week with sessions planned later in it already counts as planned.
    supabase.rpc('calendar_sessions', { ws, client: clientId, from_d: addDays(from, -6), to_d: addDays(to, 6) }),
    supabase.from('workout_logs').select('local_date').eq('client_id', clientId).gte('local_date', from).lte('local_date', to).limit(500),
  ])
  const planned = new Set(((sessions.data ?? []) as { local_date: string }[]).map((x) => x.local_date))
  const signals = { trained: new Set((workouts.data ?? []).map((x) => x.local_date as string)), planned, usesCalendar: planned.size > 0 }
  return dates.map((d) => mealDay(d, p, a, signals))
}
