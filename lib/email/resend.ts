// One way out to the email provider (Resend's HTTPS API). Callers pass finished content.
// Logs carry a label and a status code only: never addresses, links, content or the response body.
// Replies go to the CoachMetric inbox unless the caller names another address (a coach who chose to take replies).
import { CONTACT } from '../legal.ts'

export type ProviderResult =
  | { sent: true; providerId: string | null }
  | { sent: false; reason: 'not_configured' | 'failed'; status: number }

export async function sendViaResend(opts: {
  apiKey?: string; from?: string; to: string; subject: string; text: string; html: string
  replyTo?: string; unsubscribe?: string; attachments?: { filename: string; content: string; content_type: string }[] // content is base64
  idempotencyKey: string; label: string; fetchImpl?: typeof fetch
  timeoutMs?: number // longer when there are documents to send
}): Promise<ProviderResult> {
  if (!opts.apiKey || !opts.from) return { sent: false, reason: 'not_configured', status: 0 }
  try {
    const res = await (opts.fetchImpl ?? fetch)('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        'Content-Type': 'application/json',
        // Resend keeps this key for 24 hours, so a retry of the same email is not sent twice.
        'Idempotency-Key': opts.idempotencyKey,
      },
      body: JSON.stringify({ from: opts.from, to: [opts.to], subject: opts.subject, text: opts.text, html: opts.html,
        reply_to: opts.replyTo || CONTACT,
        ...(opts.attachments ? { attachments: opts.attachments } : {}),
        // The mail app's own Unsubscribe button (RFC 8058): it posts to this address, no sign-in needed.
        ...(opts.unsubscribe ? { headers: { 'List-Unsubscribe': `<${opts.unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}) }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
    })
    if (!res.ok) {
      console.error(`${opts.label} email failed`, { status: res.status })
      return { sent: false, reason: 'failed', status: res.status }
    }
    let providerId: string | null = null
    try {
      const body = (await res.json()) as { id?: unknown }
      if (typeof body.id === 'string') providerId = body.id.slice(0, 100)
    } catch {
      /* accepted without a readable body */
    }
    return { sent: true, providerId }
  } catch {
    console.error(`${opts.label} email failed`, { status: 0 })
    return { sent: false, reason: 'failed', status: 0 }
  }
}

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
