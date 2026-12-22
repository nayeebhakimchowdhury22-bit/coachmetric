'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { uuid } from '@/lib/app/context'

// Coach: the day of the week one client's check-in is due. The database checks ownership.
export async function setClientCheckinDay(ws: string, client: string, day: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, client: uuid, day: z.number().int().min(1).max(7) }).safeParse({ ws, client, day })
  if (!p.success) return { ok: false, error: friendlyError('checkin_day_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_client_checkin_day', { ws, client, p_day: day })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}`, 'layout')
  return { ok: true }
}
