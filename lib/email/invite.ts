// Invitation email. Generic on purpose (P10): no health data, no client details, no tracking.
// The coach's business name is the only variable text, and it is escaped.

import { esc, sendViaResend } from './resend.ts'

export function inviteEmail(business: string, link: string) {
  const name = business.trim().slice(0, 80) || 'Your coach'
  const subject = `${name} invited you to CoachMetric`
  const text = [
    `${name} has invited you to CoachMetric, the app they use for coaching check-ins and training.`,
    '',
    `Accept your invitation: ${link}`,
    '',
    'The link works once and expires in 7 days. CoachMetric is for adults (18+).',
    "If you weren't expecting this, you can ignore this email.",
  ].join('\n')
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#111;line-height:1.5">
<p>${esc(name)} has invited you to CoachMetric, the app they use for coaching check-ins and training.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#047857;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Accept your invitation</a></p>
<p style="color:#555;font-size:14px">The link works once and expires in 7 days. CoachMetric is for adults (18+).<br>If you weren't expecting this, you can ignore this email.</p>
</body></html>`
  return { subject, text, html }
}

export type SendResult = { sent: true } | { sent: false; reason: 'not_configured' | 'failed' }

// The idempotency key stops a retry sending twice.
export async function sendInviteEmail(opts: {
  apiKey?: string; from?: string; to: string; business: string; link: string; idempotencyKey: string
  fetchImpl?: typeof fetch
}): Promise<SendResult> {
  const r = await sendViaResend({
    apiKey: opts.apiKey, from: opts.from, to: opts.to, ...inviteEmail(opts.business, opts.link),
    idempotencyKey: `invite-${opts.idempotencyKey}`, label: 'invite', fetchImpl: opts.fetchImpl,
  })
  return r.sent ? { sent: true } : { sent: false, reason: r.reason }
}
