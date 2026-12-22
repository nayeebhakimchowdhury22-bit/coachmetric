'use server'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError, NOTICE_VERSION } from '@/lib/validation'

// Switches the signed-in person's own reminder emails on or off. No ids from the browser.
export async function setEmailReminders(on: boolean): Promise<{ ok: boolean; error?: string }> {
  const p = z.boolean().safeParse(on)
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_email_reminders', { on_off: p.data, notice_version: NOTICE_VERSION })
  if (error) return { ok: false, error: friendlyError(error.message) }
  return { ok: true }
}

// The same for emails about new messages and check-in replies.
export async function setEmailUpdates(on: boolean): Promise<{ ok: boolean; error?: string }> {
  const p = z.boolean().safeParse(on)
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_email_updates', { on_off: p.data })
  if (error) return { ok: false, error: friendlyError(error.message) }
  return { ok: true }
}
