'use server'
import { redirect } from 'next/navigation'
import { userClient } from '@/lib/supabase/server'
import { emailSchema, codeSchema, passwordSchema } from '@/lib/validation'

export type Result = { ok: true } | { ok: false; error: string }
export type Verified = { ok: true; needsPassword: boolean; needsAuthenticator: boolean }
type Client = Awaited<ReturnType<typeof userClient>>
type AuthError = { status?: number; code?: string; reasons?: string[] }

const TOO_MANY = 'Too many attempts. Wait a few minutes and try again.'
const UNAVAILABLE = 'We could not sign you in just now. Please try again later.'
// No answer, a wrong address (404) or a server fault: broken for everyone, so saying so reveals nothing.
const broken = (e: AuthError) => !e.status || e.status === 404 || e.status >= 500
// For the operator. Never the address, the code or the password.
const log = (what: string, e: AuthError) => console.error(`${what} failed`, { status: e.status ?? 0, code: e.code })

// Sends a one-time code, used to set up an account and to create or reset its password. The reply is the
// same whether or not the address has an account, so nobody can use this form to find out who is registered.
export async function requestCode(rawEmail: string): Promise<Result> {
  const email = emailSchema.safeParse(rawEmail)
  if (!email.success) return { ok: false, error: 'Enter a valid email address.' }
  const supabase = await userClient()
  // The first code creates the account. That is safe because the database sign-up gate
  // (hook_before_user_created) refuses any address without an open invitation or a coach
  // approval, so a stranger gets no account and no code.
  const { error } = await supabase.auth.signInWithOtp({ email: email.data, options: { shouldCreateUser: true } })
  if (!error) return { ok: true }
  log('requestCode', error)
  // Too many requests is about this browser or address, not about whether an account exists.
  if (error.status === 429) return { ok: false, error: 'Too many codes requested. Wait a few minutes and try again.' }
  if (broken(error)) return { ok: false, error: 'We could not send a code just now. Please try again later.' }
  // Anything else, including the sign-up gate refusing an unknown address, gets the same
  // reply as a success.
  return { ok: true }
}

export async function verifyCode(rawEmail: string, rawCode: string): Promise<Verified | { ok: false; error: string }> {
  const email = emailSchema.safeParse(rawEmail)
  const code = codeSchema.safeParse(rawCode)
  if (!email.success || !code.success) return { ok: false, error: 'Enter the code from your email.' }
  const supabase = await userClient()
  const { error } = await supabase.auth.verifyOtp({ email: email.data, token: code.data, type: 'email' })
  if (error) return { ok: false, error: 'That code is wrong or has expired. Request a new one.' }
  const [has, factor] = await Promise.all([supabase.rpc('has_password'), pendingFactor(supabase)])
  return { ok: true, needsPassword: has.data !== true, needsAuthenticator: !!factor }
}

// Everyday sign-in. One message for every refusal, so it never says whether the address has an account.
export async function signIn(rawEmail: string, password: string): Promise<Result> {
  const email = emailSchema.safeParse(rawEmail)
  if (!email.success) return { ok: false, error: 'Enter a valid email address.' }
  if (typeof password !== 'string' || !password) return { ok: false, error: 'Enter your password.' }
  const supabase = await userClient()
  const { error } = await supabase.auth.signInWithPassword({ email: email.data, password })
  if (!error) return { ok: true }
  if (error.status === 429) return { ok: false, error: TOO_MANY }
  if (broken(error)) { log('signIn', error); return { ok: false, error: UNAVAILABLE } }
  return { ok: false, error: 'That email and password don’t match. If you haven’t created a password yet, or you’ve forgotten it, use the link below.' }
}

// The caller's authenticator app, if they have one and this session has not used it yet. Supabase refuses to
// change the password of such an account until its code is entered.
async function pendingFactor(supabase: Client) {
  const { data: claims } = await supabase.auth.getClaims()
  if (claims?.claims?.aal === 'aal2') return null
  const { data } = await supabase.auth.mfa.listFactors()
  return data?.totp?.find((f) => f.status === 'verified') ?? null
}

// Creates or replaces the signed-in person's password. Supabase signs their other devices out.
// `restart`: the session is too old for this, so they need a fresh code first.
export async function setPassword(raw: string, totp?: string): Promise<{ ok: true } | { ok: false; error: string; needsAuthenticator?: boolean; restart?: boolean }> {
  const password = passwordSchema.safeParse(raw)
  if (!password.success) return { ok: false, error: password.error.issues[0].message }
  const supabase = await userClient()
  const factor = await pendingFactor(supabase)
  if (factor) {
    if (!/^\d{6}$/.test((totp ?? '').trim())) return { ok: false, needsAuthenticator: true, error: 'Enter the 6-digit code from your authenticator app.' }
    const r = await checkAuthenticator(supabase, factor.id, totp!)
    if (!r.ok) return { ...r, needsAuthenticator: true }
  }
  const { error } = await supabase.auth.updateUser({ password: password.data })
  // Typing the password they already have is fine: they know it, which is what a reset is for.
  if (!error || error.code === 'same_password') return { ok: true }
  log('setPassword', error)
  if (error.code === 'weak_password')
    return { ok: false, error: (error as AuthError).reasons?.includes('characters')
      ? 'Use a mix of capital and small letters, a number and a symbol.'
      : 'That password is too easy to guess. Try three or four unrelated words.' }
  if (error.status === 429) return { ok: false, error: TOO_MANY }
  if (['reauthentication_needed', 'session_not_found', 'session_expired', 'current_password_required'].includes(error.code ?? '') || error.name === 'AuthSessionMissingError')
    return { ok: false, restart: true, error: 'To keep your account safe, confirm your email first.' }
  return { ok: false, error: 'We could not save your password just now. Please try again later.' }
}

// Finishes setting up a coach's authenticator app (see /mfa).
export async function verifyAuthenticator(factorId: string, code: string): Promise<Result> {
  return checkAuthenticator(await userClient(), factorId, code)
}

async function checkAuthenticator(supabase: Client, factorId: string, rawCode: string): Promise<Result> {
  const code = String(rawCode).trim()
  const wrong = { ok: false as const, error: 'That code did not work. Check your authenticator app and try again.' }
  if (!/^\d{6}$/.test(code)) return wrong
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
  if (!error) return { ok: true }
  if (error.status === 429) return { ok: false, error: TOO_MANY }
  return wrong
}

export async function signOut() {
  const supabase = await userClient()
  await supabase.auth.signOut({ scope: 'local' })
  redirect('/')
}
