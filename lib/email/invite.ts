// Invitation email. Generic on purpose (P10): no health data, no client details, no tracking.
// The coach's business name is the only variable text, and it is escaped.

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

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

// Sends through Resend's HTTPS API. The idempotency key stops a retry sending twice.
export async function sendInviteEmail(opts: {
  apiKey?: string; from?: string; to: string; business: string; link: string; idempotencyKey: string
  fetchImpl?: typeof fetch
}): Promise<SendResult> {
  if (!opts.apiKey || !opts.from) return { sent: false, reason: 'not_configured' }
  const { subject, text, html } = inviteEmail(opts.business, opts.link)
  try {
    const res = await (opts.fetchImpl ?? fetch)('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `invite-${opts.idempotencyKey}`,
      },
      body: JSON.stringify({ from: opts.from, to: [opts.to], subject, text, html }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      // Status only: never the address, the link or the response body.
      console.error('invite email failed', { status: res.status })
      return { sent: false, reason: 'failed' }
    }
    return { sent: true }
  } catch {
    console.error('invite email failed', { status: 0 })
    return { sent: false, reason: 'failed' }
  }
}
