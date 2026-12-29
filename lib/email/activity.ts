// Emails about something that just happened: a new message, a finished check-in review, or something new on the
// noticeboard. They never carry the message, the reply, the notice's title or text, a client's name or a measurement. A client's email names their coach's
// business, as the invitation does; a coach's email says only that a client wrote.
import { renderEmail, STOP_LABEL } from './layout.ts'
import { CONTACT } from '../legal.ts'

const BOARD = {
  board_post: { what: 'an update', kicker: 'New update.' },
  board_guide: { what: 'a guide', kicker: 'New guide.' },
  board_event: { what: 'an event', kicker: 'New event.' },
  board_poll: { what: 'a poll', kicker: 'New poll.' },
} as const
type BoardKind = keyof typeof BOARD
export type ActivityKind = 'form_sent' | 'message_received' | 'checkin_reviewed' | BoardKind
export type ActivityContext = { workspace_id: string; to_coach: boolean; business: string | null; subject?: string | null }
export type IntakeFile = { name: string; mime: string; size: number; path: string; token: string | null }
export type PlanChange = { from: string; to: string; pence: number; places: number; up: boolean; clients: number }
export const isActivity = (k: string): k is ActivityKind => k === 'form_sent' || k === 'message_received' || k === 'checkin_reviewed' || k in BOARD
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
  if (kind === 'form_sent') return {
    subject: `${from} sent you a form on CoachMetric`, kicker: 'New form.', title: `${from} sent you a form`,
    intro: 'It’s waiting in CoachMetric. Open it to answer.', label: 'Open the form', path: x.subject ? `/c/${x.workspace_id}/forms/${x.subject}` : `/c/${x.workspace_id}`,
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

export function activityEmail(kind: ActivityKind, x: ActivityContext, origin: string, stop?: string) {
  const site = origin.replace(/\/+$/, '')
  const c = copy(kind, x)
  const link = site + c.path
  // Replies to the email reach CoachMetric, not the other person, so say so where someone might try it.
  const note = kind === 'message_received' ? 'Please reply in CoachMetric. Replies to this email don’t reach them.' : undefined
  const off = 'You can switch these emails off in CoachMetric under Settings.'
  const help = `Need help with CoachMetric? Write to ${CONTACT}.`
  const text = [c.title + '.', '', c.intro, '', `${c.label}: ${link}`, '', ...(note ? [note, ''] : []), ...(stop ? [`${STOP_LABEL}: ${stop}`] : []), off, help].join('\n')
  const html = renderEmail({
    origin: site, preheader: c.intro, kicker: c.kicker, title: c.title, intro: c.intro,
    button: { label: c.label, href: link }, note, footer: [off, help], stop,
  })
  return { subject: c.subject, text, html }
}

// To the coach, when their plan has changed. It is about their account, so there is no switch for it.
export function planEmail(workspaceId: string, p: PlanChange, origin: string) {
  const site = origin.replace(/\/+$/, '')
  const link = `${site}/coach/${workspaceId}/billing`
  const free = p.pence === 0
  const pounds = p.pence % 100 ? (p.pence / 100).toFixed(2) : String(p.pence / 100)
  const title = `You’re now on ${p.to}`
  const intro = (free ? `Your ${p.from} plan has ended, so you’ve moved to ${p.to}. It’s free` : `Your CoachMetric plan has changed from ${p.from} to ${p.to}. It’s £${pounds} a month`)
    + `, with room for up to ${p.places} active clients.`
  const over = p.clients > p.places
    ? `You have ${p.clients} active clients. They all stay and nothing changes for them, but you can’t add anyone new until you have fewer than ${p.places}, or move to a bigger plan.`
    : undefined
  const billing = 'Your invoices are on the Billing page, under Manage billing.'
  const why = 'We send this whenever your plan changes.'
  const help = `Didn’t expect this, or need help? Write to ${CONTACT}.`
  const text = [title + '.', '', intro, '', ...(over ? [over, ''] : []), `See your plan: ${link}`, '', billing, why, help].join('\n')
  const html = renderEmail({
    origin: site, preheader: intro, kicker: p.up ? 'Plan upgraded.' : 'Plan changed.', title, intro,
    button: { label: 'See your plan', href: link }, note: over ? `${over} ${billing}` : billing, footer: [why, help],
  })
  return { subject: `${title}: your CoachMetric plan has changed`, text, html }
}

// To a client who has just finished their starting questions: the documents their coach attached to them. They asked
// for this by finishing, so there is no switch for it. `attached` is false when the files couldn't be fetched.
export function intakeFilesEmail(workspaceId: string, business: string | null, files: Pick<IntakeFile, 'name'>[], attached: boolean, origin: string) {
  const site = origin.replace(/\/+$/, '')
  const from = business?.trim().slice(0, 80) || 'Your coach'
  const link = `${site}/c/${workspaceId}/intake`
  const many = files.length > 1
  const what = many ? `${files.length} documents` : 'a document'
  const title = `${from} has sent you ${what}`
  const names = files.map((f) => f.name)
  const intro = attached
    ? `Thanks for answering your starting questions. ${many ? 'These are' : 'This is'} attached: ${names.join(', ')}.`
    : `Thanks for answering your starting questions. Open CoachMetric to download ${names.join(', ')}.`
  const note = attached ? `You can also download ${many ? 'them' : 'it'} in CoachMetric whenever you need ${many ? 'them' : 'it'}.` : undefined
  const why = 'You’re getting this because you finished your starting questions on CoachMetric.'
  const help = `Need help with CoachMetric? Write to ${CONTACT}.`
  const text = [title + '.', '', intro, '', ...(note ? [note, ''] : []), `Open in CoachMetric: ${link}`, '', why, help].join('\n')
  const html = renderEmail({
    origin: site, preheader: intro, kicker: 'Welcome.', title, intro, button: { label: 'Open in CoachMetric', href: link }, note, footer: [why, help],
  })
  return { subject: title, text, html }
}
