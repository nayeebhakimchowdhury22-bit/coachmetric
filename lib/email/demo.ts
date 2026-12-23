// The two emails about a booked demo: the visitor's confirmation and the founder's notice, each with a diary entry.
import { renderEmail } from './layout.ts'
import { sendViaResend } from './resend.ts'
import { CONTACT } from '../legal.ts'
import { diaryToken, googleLink, guestEvent, icsFile } from '../demo/calendar.ts'
import { BEST_TIMES, whenLine, zoneName, type BestTime } from '../demo/when.ts'

export type DemoBooking = { starts_at: string; guest_name: string; guest_email: string; best_time: BestTime; time_zone: string }
type Opts = { origin: string; secret: string; meeting?: string }

const attach = (ics: string) => [{ filename: 'coachmetric-demo.ics', content: Buffer.from(ics).toString('base64'), content_type: 'text/calendar; charset=utf-8; method=PUBLISH' }]

export function demoGuestEmail(b: DemoBooking, o: Opts) {
  const site = o.origin.replace(/\/+$/, ''), start = new Date(b.starts_at)
  const when = whenLine(start, b.time_zone), link = `${site}/demo/diary?t=${diaryToken(start, o.secret)}`
  const title = 'Your CoachMetric demo is booked'
  const intro = `Hi ${b.guest_name}, we’ll see you on ${when}. It takes 15 minutes.`
  const steps = [
    { title: 'Add it to your diary', text: 'Use the button below, or open the calendar file attached to this email.' },
    o.meeting ? { title: 'Join the video call', text: `At the time, open ${o.meeting}` } : { title: 'Look out for the link to join', text: 'We’ll email it to you before we start.' },
    { title: 'Bring your questions', text: 'Tell us how you coach today and we’ll show you the parts that fit.' },
  ]
  const change = 'Need to change or cancel? Reply to this email.'
  const why = 'You’re getting this because this address was used to book a demo on the CoachMetric website. If that wasn’t you, reply and we’ll cancel it.'
  const text = [`${title}.`, '', intro, '', ...steps.map((s, i) => `${i + 1}. ${s.title}: ${s.text}`), '', `Add to your diary: ${link}`, '', change, why].join('\n')
  const html = renderEmail({ origin: site, preheader: when, kicker: 'You’re booked in.', title, intro, steps, button: { label: 'Add to your diary', href: link }, note: change, footer: [why] })
  return { to: b.guest_email, subject: title, text, html, replyTo: CONTACT, attachments: attach(icsFile(guestEvent(start, o.meeting))) }
}

export function demoHostEmail(b: DemoBooking, o: Opts) {
  const start = new Date(b.starts_at), when = whenLine(start, b.time_zone)
  const title = `${b.guest_name} has booked a demo`
  const facts: [string, string][] = [['Name', b.guest_name], ['Email', b.guest_email], ['When', when], ['Best time for them', b.best_time === 'any' ? 'Flexible' : BEST_TIMES[b.best_time]], ['Their time zone', zoneName(b.time_zone)]]
  const event = { start, title: `CoachMetric demo: ${b.guest_name}`, where: o.meeting, details: facts.filter(([k]) => k !== 'When').map(([k, v]) => `${k}: ${v}`).join('\n') }
  // Without a standing meeting link, the visitor is added as a guest: saving the event in Google Calendar can then send them the video link.
  const link = googleLink(event, o.meeting ? undefined : b.guest_email)
  const note = o.meeting ? `They have your meeting link: ${o.meeting}`
    : 'They’ve been told a link to join is on its way. The button opens Google Calendar with them already invited: add video conferencing, save, and send the invitation.'
  const reply = `Reply to this email to write to ${b.guest_name}.`
  const text = [`${title}.`, '', ...facts.map(([k, v]) => `${k}: ${v}`), '', `Add to Google Calendar: ${link}`, '', note, reply].join('\n')
  const html = renderEmail({ origin: o.origin, preheader: when, kicker: 'New demo.', title, intro: `${when}, for 15 minutes.`, facts, button: { label: 'Add to Google Calendar', href: link }, note, footer: [reply] })
  return { to: CONTACT, subject: `Demo booked: ${b.guest_name}, ${when}`, text, html, replyTo: b.guest_email, attachments: attach(icsFile(event)) }
}

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>
type Claimed = DemoBooking & { booking_id: string; recipient: 'guest' | 'host'; attempts: number }

// Sends what is waiting; the every-minute email job calls it. Failed ones are tried again by a later run.
export async function runDemoEmails(o: Opts & { rpc: Rpc; apiKey?: string; from?: string; fetchImpl?: typeof fetch; pauseMs?: number }) {
  const s = { claimed: 0, accepted: 0, failed: 0 }
  if (!o.apiKey || !o.from) return s
  const c = await o.rpc('job_claim_demo_emails', { token: o.secret, max_rows: 20 })
  if (c.error) throw new Error('demo claim failed')
  for (const r of (c.data ?? []) as Claimed[]) {
    s.claimed++
    const res = await sendViaResend({ apiKey: o.apiKey, from: o.from, ...(r.recipient === 'guest' ? demoGuestEmail : demoHostEmail)(r, o),
      idempotencyKey: `demo-${r.booking_id}-${r.recipient}`, label: `demo_${r.recipient}`, fetchImpl: o.fetchImpl })
    if (res.sent) s.accepted++
    else s.failed++
    const rep = await o.rpc('job_report_demo_email', { token: o.secret, booking: r.booking_id, who: r.recipient, accepted: res.sent,
      provider_id: res.sent ? res.providerId : null, error_code: res.sent ? null : String(res.status) })
    if (rep.error) throw new Error('demo report failed')
    if (o.pauseMs) await new Promise((done) => setTimeout(done, o.pauseMs))
  }
  return s
}
