'use server'
import { redirect } from 'next/navigation'
import { userClient } from '@/lib/supabase/server'
import { emailSchema, codeSchema } from '@/lib/validation'

export type Result = { ok: true } | { ok: false; error: string }

// Sends a one-time code. The reply is the same whether or not the address has an account,
// so nobody can use this form to find out who is registered.
export async function requestCode(rawEmail: string, purpose: 'sign-in' | 'join'): Promise<Result> {
  const email = emailSchema.safeParse(rawEmail)
  if (!email.success) return { ok: false, error: 'Enter a valid email address.' }
  const supabase = await userClient()
  // A first sign-in creates the account. That is safe because the database sign-up gate
  // (hook_before_user_created) refuses any address without an open invitation or a coach
  // approval, so a stranger gets no account and no code. An approved coach signing in for
  // the first time comes through 'sign-in', so it must be allowed to create the account.
  void purpose
  const { error } = await supabase.auth.signInWithOtp({ email: email.data, options: { shouldCreateUser: true } })
  if (!error) return { ok: true }
  const status = (error as { status?: number }).status ?? 0
  // Log what went wrong for the operator, never the address.
  console.error('requestCode failed', { status, code: (error as { code?: string }).code })
  // Too many requests is about this browser or address, not about whether an account exists.
  if (status === 429) return { ok: false, error: 'Too many codes requested. Wait a few minutes and try again.' }
  // No answer, a wrong address (404) or a server fault means sign-in is broken for everyone,
  // so saying so reveals nothing about any one address.
  if (status === 0 || status === 404 || status >= 500)
    return { ok: false, error: 'We could not send a code just now. Please try again later.' }
  // Anything else, including the sign-up gate refusing an unknown address, gets the same
  // reply as a success.
  return { ok: true }
}

export async function verifyCode(rawEmail: string, rawCode: string): Promise<Result> {
  const email = emailSchema.safeParse(rawEmail)
  const code = codeSchema.safeParse(rawCode)
  if (!email.success || !code.success) return { ok: false, error: 'Enter the 6-digit code from your email.' }
  const supabase = await userClient()
  const { error } = await supabase.auth.verifyOtp({ email: email.data, token: code.data, type: 'email' })
  if (error) return { ok: false, error: 'That code is wrong or has expired. Request a new one.' }
  return { ok: true }
}

export async function signOut() {
  const supabase = await userClient()
  await supabase.auth.signOut({ scope: 'local' })
  redirect('/')
}
