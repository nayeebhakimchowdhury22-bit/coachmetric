'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'

// CM15 habits. The database checks ownership, rules, dates and the unlock rule again.
const uuid = z.uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
type R = { ok: true; id?: string; success?: boolean } | { ok: false; error: string }
const num = z.number().finite().nullable()

const habitSchema = z.object({
  name: z.string().trim().min(1).max(60), kind: z.enum(['yesno', 'number', 'scale', 'time']), unit: z.string().trim().max(12),
  lo: num, hi: num, perWeek: z.number().int().min(1).max(7).nullable(), tier: z.enum(['foundation', 'growth', 'mastery']),
  cue: z.string().trim().max(140), metric: z.enum(['steps', 'sleep_hours']).nullable(),
})
export type HabitInput = z.infer<typeof habitSchema>

export async function saveHabit(ws: string, id: string | null, input: HabitInput): Promise<R> {
  const p = z.object({ ws: uuid, id: uuid.nullable(), h: habitSchema }).safeParse({ ws, id, h: input })
  if (!p.success) return { ok: false, error: friendlyError('habit_fields_invalid') }
  const h = p.data.h
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_habit', { ws: p.data.ws, habit: p.data.id, name: h.name, kind: h.kind, unit: h.unit || null,
    rule_min: h.lo, rule_max: h.hi, per_week: h.perWeek, tier: h.tier, cue: h.cue || null, metric_key: h.metric })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/habits`)
  return { ok: true, id: data as string }
}

export async function archiveHabit(ws: string, id: string, archived: boolean): Promise<R> {
  const p = z.object({ ws: uuid, id: uuid, a: z.boolean() }).safeParse({ ws, id, a: archived })
  if (!p.success) return { ok: false, error: friendlyError('habit_not_found') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('archive_habit', { ws: p.data.ws, habit: p.data.id, archived: p.data.a })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/habits`)
  return { ok: true }
}

export async function assignHabit(ws: string, clientId: string, input: { habit: string; starts: string; ends: string | null; lo: number | null; hi: number | null; perWeek: number | null }): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, habit: uuid, starts: isoDate, ends: isoDate.nullable(), lo: num, hi: num, perWeek: z.number().int().min(1).max(7).nullable() })
    .safeParse({ ws, c: clientId, ...input })
  if (!p.success) return { ok: false, error: friendlyError('habit_dates_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('assign_habit', { client: p.data.c, habit: p.data.habit, starts: p.data.starts, ends: p.data.ends,
    rule_min: p.data.lo, rule_max: p.data.hi, per_week: p.data.perWeek })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`)
  return { ok: true, id: data as string }
}

export async function changeAssignment(ws: string, clientId: string, assignment: string, action: 'pause' | 'resume' | 'end'): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, a: uuid, act: z.enum(['pause', 'resume', 'end']) }).safeParse({ ws, c: clientId, a: assignment, act: action })
  if (!p.success) return { ok: false, error: friendlyError('habit_not_found') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('change_habit_assignment', { assignment: p.data.a, action: p.data.act })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`)
  return { ok: true }
}

export async function logHabit(ws: string, assignment: string, date: string, value: number): Promise<R> {
  const p = z.object({ ws: uuid, a: uuid, d: isoDate, v: z.number().finite() }).safeParse({ ws, a: assignment, d: date, v: value })
  if (!p.success) return { ok: false, error: friendlyError('habit_value_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('log_habit', { ws: p.data.ws, assignment: p.data.a, on_date: p.data.d, value: p.data.v })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true, success: data as boolean }
}
