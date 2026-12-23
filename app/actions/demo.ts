'use server'
import { createHmac } from 'node:crypto'
import { headers } from 'next/headers'
import { env } from '@/lib/env'
import { CONTACT } from '@/lib/legal'
import { demoSchema } from '@/lib/demo/request'
import { demoDb, demoSlots } from '@/lib/demo/server'
import { diaryToken, googleLink, guestEvent, outlookLink } from '@/lib/demo/calendar'

export type Diary = { google: string; outlook: string; file: string }
export type DemoResult = { ok: true; diary: Diary } | { ok: false; error: string; slots?: string[] }

const SORRY = `We couldn’t book that just now. Please try again, or write to ${CONTACT}.`

// Called by anyone on the website. The emails are queued with the booking and sent by the every-minute email job.
export async function bookDemo(input: unknown, website: string): Promise<DemoResult> {
  const r = demoSchema.safeParse(input)
  if (!r.success) return { ok: false, error: r.error.issues[0].path[0] === 'name' || r.error.issues[0].path[0] === 'email' ? r.error.issues[0].message : SORRY }
  const e = env(), secret = e.CRON_SECRET
  if (!secret || website) return { ok: false, error: SORRY } // `website` is a hidden box only form-filling robots complete
  const { name, email, best, start, zone } = r.data
  const slots = await demoSlots()
  if (!slots) return { ok: false, error: SORRY }
  // Only a time that is really on offer: the browser's word isn't taken for it. One already booked is let through, so a
  // second press by the same person gets their confirmation and anyone else is told it has gone.
  const h = await headers(), address = h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown'
  const at = new Date(start)
  const { data, error } = slots.includes(at.toISOString()) || await isTaken(at)
    ? await demoDb().rpc('book_demo', { token: secret, starts: at.toISOString(), guest_name: name, guest_email: email, best_time: best, time_zone: zone,
        source: createHmac('sha256', secret).update(`demo-source:v1:${address}`).digest('hex') })
    : { data: 'taken', error: null }
  if (error) { console.error('book demo failed', { code: error.code }); return { ok: false, error: SORRY } }
  if (data === 'taken') return { ok: false, error: 'Sorry, that time has just gone. Please pick another.', slots: (await demoSlots()) ?? slots }
  if (data === 'enough') return { ok: false, error: `This email address already has two demos coming up. To change one, write to ${CONTACT}.` }
  if (data !== 'booked') return { ok: false, error: `We’ve had a lot of bookings today. Please write to ${CONTACT} and we’ll find you a time.` }
  const event = guestEvent(at, e.DEMO_MEETING_URL)
  return { ok: true, diary: { google: googleLink(event), outlook: outlookLink(event), file: `/demo/diary.ics?t=${diaryToken(at, secret)}` } }
}

async function isTaken(at: Date) {
  const { data } = await demoDb().rpc('demo_taken', { token: env().CRON_SECRET })
  return ((data ?? []) as string[]).some((t) => +new Date(t) === +at)
}
