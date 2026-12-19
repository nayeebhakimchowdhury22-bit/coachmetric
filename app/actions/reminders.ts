'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { uuid } from '@/lib/app/context'

// Coach: which reminder emails one client gets. The database checks ownership and
// still respects the client's own opt-out when it sends.
export async function setClientReminders(ws: string, client: string, daily: boolean, weekly: boolean):
  Promise<{ ok: true } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, client: uuid, daily: z.boolean(), weekly: z.boolean() }).safeParse({ ws, client, daily, weekly })
  if (!p.success) return { ok: false, error: friendlyError('reminders_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_client_reminders', { ws, client, p_daily: daily, p_weekly: weekly })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}/clients/${client}`)
  return { ok: true }
}
