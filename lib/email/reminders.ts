// Reminder and alert emails (P10). Deliberately generic: the subject and body name no client,
// no measurement, no feedback and no business. The link goes to sign-in, never to a record.
import { renderEmail } from './layout.ts'
import { CONTACT } from '../legal.ts'

export type ReminderKind = 'checkin_reminder' | 'coach_missed_checkins' | 'daily_reminder'

const COPY: Record<ReminderKind, { line: string; kicker: string; title: string; intro: string }> = {
  checkin_reminder: { line: 'Your weekly check-in is ready. Sign in to CoachMetric to complete it.', kicker: 'Check-in time.',
    title: 'Your weekly check-in is ready', intro: 'It takes about a minute, and your coach reads it alongside your week.' },
  daily_reminder: { line: "Today's check-in is still open. Sign in to CoachMetric to log it.", kicker: 'Today’s log.',
    title: 'Today’s check-in is still open', intro: 'A few taps is all it takes. Fill in what you have and leave the rest.' },
  coach_missed_checkins: { line: 'Some check-ins from last week are still outstanding. Sign in to CoachMetric to see them.', kicker: 'A few to chase.',
    title: 'Some check-ins from last week are still outstanding', intro: 'Sign in to see who hasn’t sent theirs yet and nudge them along.' },
}

export function reminderEmail(kind: ReminderKind, origin: string) {
  const link = `${origin.replace(/\/+$/, '')}/sign-in`
  const subject = 'You have an update in CoachMetric'
  const footer = 'You can switch these emails off in CoachMetric under Settings.'
  const c = COPY[kind]
  const help = `Questions? Reply to this email or write to ${CONTACT}.`
  const text = [c.line, '', `Sign in: ${link}`, '', footer, help].join('\n')
  const html = renderEmail({
    sender: 'CoachMetric', preheader: c.line, kicker: c.kicker, title: c.title, intro: c.intro,
    button: { label: 'Open CoachMetric', href: link }, footer: [footer, help, 'CoachMetric · check-ins and training for coaches and their clients'],
  })
  return { subject, text, html }
}
