'use server'
import { revalidatePath } from 'next/cache'
import { userClient } from '@/lib/supabase/server'
import { env } from '@/lib/env'
import { sendInviteEmail } from '@/lib/email/invite'
import { brandAssetPath } from '@/lib/app/logo-check'
import { businessIdentity } from '@/lib/app/brand'
import { emailSchema, nameSchema, tokenSchema, friendlyError, COACH_PLAN_FULL, NOTICE_VERSION } from '@/lib/validation'
import { z } from 'zod'

const uuid = z.uuid()

export type InviteReminders = { daily: boolean; weekly: boolean }

export async function createInvitation(workspaceId: string, rawEmail: string, reminders: InviteReminders = { daily: false, weekly: true }, checkinDay = 1):
  Promise<{ ok: true; link: string; emailed: boolean } | { ok: false; error: string }> {
  const ws = uuid.safeParse(workspaceId)
  const email = emailSchema.safeParse(rawEmail)
  if (!ws.success || !email.success) return { ok: false, error: 'Enter a valid email address.' }
  const day = z.number().int().min(1).max(7).safeParse(checkinDay)
  if (!day.success) return { ok: false, error: friendlyError('checkin_day_invalid') }
  const supabase = await userClient()
  // The database checks that the caller owns this workspace, has MFA and has a free place.
  const { data, error } = await supabase.rpc('create_invitation', { ws: ws.data, invitee_email: email.data })
  if (error || !data?.[0]) return { ok: false, error: error?.message?.includes('plan_capacity') ? COACH_PLAN_FULL : friendlyError(error?.message) }
  // Reminder emails and the check-in day the coach chose; copied onto the client when they join.
  const daily = reminders?.daily === true, weekly = reminders?.weekly !== false
  const invitation = data[0].invitation_id
  let sErr = daily || !weekly ? (await supabase.rpc('set_invitation_reminders', { ws: ws.data, invitation, p_daily: daily, p_weekly: weekly })).error : null
  if (!sErr && day.data !== 1) sErr = (await supabase.rpc('set_invitation_checkin_day', { ws: ws.data, invitation, p_day: day.data })).error
  if (sErr) {
    // Don't leave behind an invitation with the wrong settings: withdraw it and let the coach retry.
    await supabase.from('invitations').update({ revoked_at: new Date().toISOString() }).eq('id', invitation)
    return { ok: false, error: friendlyError(sErr.message) }
  }
  revalidatePath(`/coach/${ws.data}/invite`)
  // Token sits in the fragment, which browsers never send to servers or put in referrers.
  const link = `${env().APP_ORIGIN}/join#${data[0].token}`
  // Read through the coach's own session, so RLS decides what name may be used.
  const { data: wsRow } = await supabase.from('workspaces').select('name, business_name, brand_color, invite_theme, invite_reply_to, logo_version').eq('id', ws.data).maybeSingle()
  const e = env()
  // Emergency stop (P11): when email is switched off, the coach copies the link instead.
  const { data: emailOn } = await supabase.rpc('email_sending_on')
  if (emailOn !== true) return { ok: true, link, emailed: false }
  // Reply-to only when the coach opted in, and only their own sign-in address, which the sign-in code verified.
  let replyTo: string | null = null
  if (wsRow?.invite_reply_to) {
    const { data: u } = await supabase.auth.getUser()
    const addr = emailSchema.safeParse(u.user?.email ?? '')
    if (addr.success && u.user?.email_confirmed_at) replyTo = addr.data
  }
  const mail = await sendInviteEmail({
    apiKey: e.RESEND_API_KEY, from: e.EMAIL_FROM, to: email.data,
    business: wsRow ? businessIdentity(wsRow) : 'Your coach', link, idempotencyKey: data[0].invitation_id,
    theme: wsRow?.invite_theme === 'plain' ? 'plain' : 'brand', brand: wsRow?.brand_color, replyTo,
    logo: wsRow?.logo_version ? `${e.APP_ORIGIN}${brandAssetPath(ws.data, wsRow.logo_version, 'logo')}` : null,
  })
  return { ok: true, link, emailed: mail.sent }
}

export async function revokeInvitation(workspaceId: string, invitationId: string) {
  const ws = uuid.safeParse(workspaceId)
  const id = uuid.safeParse(invitationId)
  if (!ws.success || !id.success) return
  const supabase = await userClient()
  await supabase.from('invitations').update({ revoked_at: new Date().toISOString() }).eq('id', id.data)
  revalidatePath(`/coach/${ws.data}/invite`)
}

export async function redeemInvitation(input: { token: string; name: string; adult: boolean; noticeAccepted: boolean }):
  Promise<{ ok: true } | { ok: false; error: string }> {
  const token = tokenSchema.safeParse(input.token)
  const name = nameSchema.safeParse(input.name)
  if (!token.success) return { ok: false, error: friendlyError('invitation_invalid') }
  if (!name.success) return { ok: false, error: name.error.issues[0].message }
  if (!input.adult) return { ok: false, error: friendlyError('adult_required') }
  if (!input.noticeAccepted) return { ok: false, error: 'Please read and accept the privacy notice to continue.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('redeem_invitation', {
    token: token.data, display_name: name.data, adult: true, notice_version: NOTICE_VERSION,
  })
  if (error) return { ok: false, error: friendlyError(error.message) }
  return { ok: true }
}
