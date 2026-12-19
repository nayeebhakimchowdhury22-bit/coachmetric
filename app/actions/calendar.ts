'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'

// CM21 calendar. The database checks ownership, the programme, dates and times again.
const uuid = z.uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export type Slot = { session: string; weekday: number; time: string }
export type MoveRow = { original_date: string; from_date: string; from_time: string; to_date: string; to_time: string }

export async function setTrainingSchedule(ws: string, clientId: string, effective: string, slots: Slot[]): Promise<{ ok: true; n: number } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, c: uuid, e: isoDate, s: z.array(z.object({ session: uuid, weekday: z.number().int().min(1).max(7), time: hhmm })).max(14) })
    .safeParse({ ws, c: clientId, e: effective, s: slots })
  if (!p.success) return { ok: false, error: friendlyError('schedule_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('set_training_schedule', { client: p.data.c, effective: p.data.e, slots: p.data.s })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`); revalidatePath(`/coach/${p.data.ws}/calendar`)
  return { ok: true, n: Number(data) }
}

// apply = false returns the preview and writes nothing.
export async function moveSession(ws: string, rule: string, on: string, newDate: string, newTime: string, scope: 'one' | 'future', apply: boolean):
  Promise<{ ok: true; rows: MoveRow[] } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, r: uuid, on: isoDate, d: isoDate, t: hhmm, s: z.enum(['one', 'future']), a: z.boolean() })
    .safeParse({ ws, r: rule, on, d: newDate, t: newTime, s: scope, a: apply })
  if (!p.success) return { ok: false, error: friendlyError('move_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('move_session', { rule: p.data.r, on_date: p.data.on, new_date: p.data.d, new_time: p.data.t, scope: p.data.s, apply: p.data.a })
  if (error) return { ok: false, error: friendlyError(error.message) }
  // No revalidatePath here: it would re-render this move page, where a moved-away session no longer exists.
  // The calendar is rendered fresh on every visit.
  const t = (x: string) => x.slice(0, 5)
  return { ok: true, rows: ((data ?? []) as MoveRow[]).map((r) => ({ ...r, from_time: t(r.from_time), to_time: t(r.to_time) })) }
}
