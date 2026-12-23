// Emails about something that just happened: a new message, a finished check-in review, or something new on the
// noticeboard. They never carry the message, the reply, the notice's title or text, a client's name or a measurement. A client's email names their coach's
// business, as the invitation does; a coach's email says only that a client wrote.
import { renderEmail } from './layout.ts'
import { CONTACT } from '../legal.ts'

const BOARD = {
  board_post: { what: 'an update', kicker: 'New update.' },
  board_guide: { what: 'a guide', kicker: 'New guide.' },
  board_event: { what: 'an event', kicker: 'New event.' },
  board_poll: { what: 'a poll', kicker: 'New poll.' },
} as const
type BoardKind = keyof typeof BOARD
export type ActivityKind = 'message_received' | 'checkin_reviewed' | BoardKind
export type ActivityContext = { workspace_id: string; to_coach: boolean; business: string | null }
export const isActivity = (k: string): k is ActivityKind => k === 'message_received' || k === 'checkin_reviewed' || k in BOARD
const BOARD_INTRO: Record<BoardKind, string> = {
  board_post: 'Open the noticeboard in CoachMetric to read it.',
  board_guide: 'Open the noticeboard in CoachMetric to read it, and come back to it whenever you like.',
  board_event: 'Open the noticeboard in CoachMetric to see when it is and say if you’re going.',
  board_poll: 'Open the noticeboard in CoachMetric to see the choices and vote.',
}

function copy(kind: ActivityKind, x: ActivityContext) {
  const from = x.business?.trim().slice(0, 80) || 'Your coach'
  if (kind === 'checkin_reviewed') return {
    subject: `${from} has reviewed your check-in`, kicker: 'Your review is in.', title: `${from} has reviewed your check-in`,
    intro: 'Open CoachMetric to read the reply and see what to focus on next.', label: 'See your review', path: `/c/${x.workspace_id}/checkin`,
  }
  if (kind !== 'message_received') return {
    subject: `${from} posted ${BOARD[kind].what} on CoachMetric`, kicker: BOARD[kind].kicker, title: `${from} posted ${BOARD[kind].what}`,
    intro: BOARD_INTRO[kind], label: 'Open the noticeboard', path: `/c/${x.workspace_id}/board`,
  }
  if (x.to_coach) return {
    subject: 'A client sent you a message on CoachMetric', kicker: 'New message.', title: 'A client sent you a message',
    intro: 'It’s waiting in your CoachMetric messages. Open it to read and reply.', label: 'Read and reply', path: `/coach/${x.workspace_id}/messages`,
  }
  return {
    subject: `${from} sent you a message on CoachMetric`, kicker: 'New message.', title: `${from} sent you a message`,
    intro: 'It’s waiting in your CoachMetric messages. Open it to read and reply.', label: 'Read and reply', path: `/c/${x.workspace_id}/messages`,
  }
}

export function activityEmail(kind: ActivityKind, x: ActivityContext, origin: string) {
  const site = origin.replace(/\/+$/, '')
  const c = copy(kind, x)
  const link = site + c.path
  // Replies to the email reach CoachMetric, not the other person, so say so where someone might try it.
  const note = kind === 'message_received' ? 'Please reply in CoachMetric. Replies to this email don’t reach them.' : undefined
  const off = 'You can switch these emails off in CoachMetric under Settings.'
  const help = `Need help with CoachMetric? Write to ${CONTACT}.`
  const text = [c.title + '.', '', c.intro, '', `${c.label}: ${link}`, '', ...(note ? [note, ''] : []), off, help].join('\n')
  const html = renderEmail({
    origin: site, preheader: c.intro, kicker: c.kicker, title: c.title, intro: c.intro,
    button: { label: c.label, href: link }, note, footer: [off, help],
  })
  return { subject: c.subject, text, html }
}
