// Invitation email. Generic on purpose (P10): no health data, no client details, no tracking.
// The coach's business name is the only variable text, and it is escaped. Colours come from the
// workspace's branding (CM19); the reply-to address is the coach's verified sign-in address, only when they opt in.

import { sendViaResend } from './resend.ts'
import { renderEmail } from './layout.ts'
import { inviteModel, type InviteLook } from './invite-model.ts'

// preview: the Settings page draws it with this site's own images; a sent email needs full addresses.
export function inviteEmail(look: InviteLook | string, link: string, preview = false) {
  const m = inviteModel(typeof look === 'string' ? { business: look } : look)
  const text = [
    m.title,
    '',
    m.intro,
    '',
    ...m.steps.flatMap((st, i) => [`${i + 1}. ${st.title}: ${st.text}`]),
    '',
    `Accept your invitation: ${link}`,
    '',
    ...m.notes,
    ...(m.replyNote ? ['', m.replyNote] : []),
  ].join('\n')
  const html = renderEmail({
    origin: /^https?:/.test(link) && !preview ? new URL(link).origin : undefined, from: m.name, brand: m.brand, logo: m.logo, preheader: m.preheader, kicker: m.kicker, title: m.title, intro: m.intro,
    steps: m.steps, button: { label: m.button.label, href: link }, note: m.notes[0],
    footer: [...m.notes.slice(1), ...(m.replyNote ? [m.replyNote] : []), 'Sent by CoachMetric for ' + m.name + '.'],
  })
  return { subject: m.subject, text, html }
}

export type SendResult = { sent: true } | { sent: false; reason: 'not_configured' | 'failed' }

// The idempotency key stops a retry sending twice.
export async function sendInviteEmail(opts: {
  apiKey?: string; from?: string; to: string; business: string; link: string; idempotencyKey: string
  theme?: 'brand' | 'plain'; brand?: string | null; replyTo?: string | null; logo?: string | null
  fetchImpl?: typeof fetch
}): Promise<SendResult> {
  const look: InviteLook = { business: opts.business, theme: opts.theme, brand: opts.brand, replyTo: !!opts.replyTo, logo: opts.logo }
  const r = await sendViaResend({
    apiKey: opts.apiKey, from: opts.from, to: opts.to, ...inviteEmail(look, opts.link), replyTo: opts.replyTo ?? undefined,
    idempotencyKey: `invite-${opts.idempotencyKey}`, label: 'invite', fetchImpl: opts.fetchImpl,
  })
  return r.sent ? { sent: true } : { sent: false, reason: r.reason }
}
