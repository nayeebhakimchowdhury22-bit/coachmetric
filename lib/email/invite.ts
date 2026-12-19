// Invitation email. Generic on purpose (P10): no health data, no client details, no tracking.
// The coach's business name is the only variable text, and it is escaped. Colours come from the
// workspace's branding (CM19); the reply-to address is the coach's verified sign-in address, only when they opt in.

import { esc, sendViaResend } from './resend.ts'
import { inviteModel, type InviteLook } from './invite-model.ts'

export function inviteEmail(look: InviteLook | string, link: string) {
  const m = inviteModel(typeof look === 'string' ? { business: look } : look)
  const text = [
    m.intro,
    '',
    `Accept your invitation: ${link}`,
    '',
    ...m.notes,
    ...(m.replyNote ? ['', m.replyNote] : []),
  ].join('\n')
  // With a logo: the logo on white over a line in the brand colour (logos are drawn for light backgrounds).
  // Email apps often hold images back, so the alt text is the business name.
  const header = m.header && m.logo && /^https:\/\//.test(m.logo)
    ? `<div style="padding:16px 20px 12px;border-bottom:4px solid ${m.header.bg}"><img src="${esc(m.logo)}" alt="${esc(m.name)}" height="40" style="display:block;height:40px;width:auto;max-width:200px;border:0;font-weight:700;font-size:18px;color:#111"></div>`
    : m.header
    ? `<div style="background:${m.header.bg};color:${m.header.ink};padding:16px 20px;border-radius:10px 10px 0 0;font-weight:700;font-size:18px">${esc(m.name)}</div>`
    : ''
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#111;line-height:1.5">
${header}<div style="padding:${m.header ? '4px 20px 12px' : '0'}">
<p>${esc(m.intro)}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:${m.button.bg};color:${m.button.ink};padding:10px 18px;border-radius:8px;text-decoration:none">${esc(m.button.label)}</a></p>
<p style="color:#555;font-size:14px">${m.notes.map(esc).join('<br>')}</p>
${m.replyNote ? `<p style="color:#555;font-size:14px">${esc(m.replyNote)}</p>` : ''}</div>
</body></html>`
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
