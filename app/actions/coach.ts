'use server'
import { redirect } from 'next/navigation'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'

export async function claimWorkspace(timeZone: string): Promise<{ ok: false; error: string }> {
  const supabase = await userClient()
  const { error } = await supabase.rpc('claim_coach_workspace', { time_zone: timeZone || 'Europe/London' })
  if (error) return { ok: false, error: friendlyError(error.message) }
  redirect('/mfa')
}
