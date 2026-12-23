// Diary entries for a demo: an .ics file (Apple, Outlook and most others) and ready-filled Google and Outlook.com links.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { CONTACT } from '../legal.ts'
import { MINUTES } from './when.ts'

export type DemoEvent = { start: Date; title: string; details: string; where?: string }
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '')
const end = (d: Date) => new Date(d.getTime() + MINUTES * 60_000)
const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
// Calendar files wrap at 75 bytes; a wrapped line starts with a space.
function fold(line: string) {
  const out: string[] = []
  let cur = ''
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 74) { out.push(cur); cur = ' ' }
    cur += ch
  }
  return [...out, cur].join('\r\n')
}

export function icsFile(e: DemoEvent, now = new Date()): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CoachMetric//Demo//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    // The same demo always has the same id, so adding it twice updates one entry.
    `UID:demo-${stamp(e.start)}@coachmetric.app`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(end(e.start))}`,
    `SUMMARY:${text(e.title)}`, `DESCRIPTION:${text(e.details)}`, ...(e.where ? [`LOCATION:${text(e.where)}`] : []),
    'STATUS:CONFIRMED', 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(e.title)}`, 'TRIGGER:-PT15M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'
}

export function googleLink(e: DemoEvent, guest?: string) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${stamp(e.start)}/${stamp(end(e.start))}`, details: e.details })
  if (e.where) q.set('location', e.where)
  if (guest) q.set('add', guest)
  return `https://calendar.google.com/calendar/render?${q}`
}
export function outlookLink(e: DemoEvent) {
  const q = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: e.title, startdt: e.start.toISOString(), enddt: end(e.start).toISOString(), body: e.details })
  if (e.where) q.set('location', e.where)
  return `https://outlook.live.com/calendar/0/deeplink/compose?${q}`
}

// What the visitor's own diary says.
export const guestEvent = (start: Date, meeting?: string): DemoEvent => ({
  start, title: 'CoachMetric demo', where: meeting,
  details: `Your 15 minute look around CoachMetric.\n${meeting ? `Join here: ${meeting}` : 'We’ll email you the link to join before we start.'}\nNeed to change it? Write to ${CONTACT}.`,
})

// The link in the email opens a page with the diary buttons. It carries the time and a signature, nothing about the person.
const sign = (at: string, secret: string) => createHmac('sha256', secret).update(`demo-diary:v1:${at}`).digest('base64url').slice(0, 22)
export const diaryToken = (start: Date, secret: string) => { const at = String(start.getTime() / 60_000); return `${at}.${sign(at, secret)}` }
export function readDiaryToken(t: string | null | undefined, secret: string | undefined): Date | null {
  const m = /^(\d{8,9})\.([\w-]{22})$/.exec(t ?? '')
  if (!m || !secret) return null
  return timingSafeEqual(Buffer.from(sign(m[1], secret)), Buffer.from(m[2])) ? new Date(+m[1] * 60_000) : null
}
