// Reminder and alert emails (P10). Deliberately generic: the subject and body name no client,
// no measurement, no feedback and no business. The link goes to sign-in, never to a record.
import { esc } from './resend.ts'

export type ReminderKind = 'checkin_reminder' | 'coach_missed_checkins' | 'daily_reminder'

const LINES: Record<ReminderKind, string> = {
  checkin_reminder: 'Your weekly check-in is ready. Sign in to CoachMetric to complete it.',
  daily_reminder: "Today's check-in is still open. Sign in to CoachMetric to log it.",
  coach_missed_checkins: 'Some check-ins from last week are still outstanding. Sign in to CoachMetric to see them.',
}

export function reminderEmail(kind: ReminderKind, origin: string) {
  const link = `${origin.replace(/\/+$/, '')}/sign-in`
  const subject = 'You have an update in CoachMetric'
  const footer = 'You can switch these emails off in CoachMetric under Settings.'
  const text = [LINES[kind], '', `Sign in: ${link}`, '', footer].join('\n')
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#111;line-height:1.5">
<p>${esc(LINES[kind])}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#047857;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Sign in to CoachMetric</a></p>
<p style="color:#555;font-size:14px">${esc(footer)}</p>
</body></html>`
  return { subject, text, html }
}
