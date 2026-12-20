'use server'
import { redirect } from 'next/navigation'
import { userClient } from '@/lib/supabase/server'
import { friendlyError, emailSchema } from '@/lib/validation'
import { requestCode, type Result } from '@/app/actions/auth'

export async function claimWorkspace(timeZone: string): Promise<{ ok: false; error: string }> {
  const supabase = await userClient()
  const { error } = await supabase.rpc('claim_coach_workspace', { time_zone: timeZone || 'Europe/London' })
  if (error) return { ok: false, error: friendlyError(error.message) }
  redirect('/mfa')
}

// "Join now": records a self-made approval for this address (free Starter plan), then emails the
// sign-in code. The reply is the same whether or not the address already has an account.
export async function startCoachSignup(rawEmail: string, rawBusiness: string): Promise<Result> {
  const email = emailSchema.safeParse(rawEmail)
  if (!email.success) return { ok: false, error: 'Enter a valid email address.' }
  const business = rawBusiness.trim()
  if (!business || business.length > 80) return { ok: false, error: friendlyError('business_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('start_coach_signup', { coach_email: email.data, business })
  if (error) return { ok: false, error: error.message.includes('paused') ? 'New sign-ups are paused for a moment. Please try again later.' : friendlyError(error.message) }
  return requestCode(email.data, 'sign-in')
}
