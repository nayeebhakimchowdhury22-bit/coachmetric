import type { Metadata } from 'next'
import { DemoShell } from '@/components/marketing/DemoShell'
import { DiaryButtons } from '@/components/marketing/DiaryButtons'
import { env } from '@/lib/env'
import { CONTACT } from '@/lib/legal'
import { diaryToken, googleLink, guestEvent, outlookLink, readDiaryToken } from '@/lib/demo/calendar'
import { UK, whenLine } from '@/lib/demo/when'

export const metadata: Metadata = { title: 'Add your demo to your diary · CoachMetric', robots: { index: false }, referrer: 'no-referrer' }

// Opened from the confirmation email.
export default async function DiaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t } = await searchParams
  const e = env(), start = readDiaryToken(typeof t === 'string' ? t : null, e.CRON_SECRET)
  if (!start) return (
    <DemoShell><section className="dm-card dm-narrow"><h1>This link doesn’t work</h1>
      <p>Open the calendar file attached to your confirmation email instead, or write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p></section></DemoShell>
  )
  const event = guestEvent(start, e.DEMO_MEETING_URL)
  return (
    <DemoShell><section className="dm-card dm-narrow">
      <h1>Add your demo to your diary</h1>
      <p><b>{whenLine(start, UK)}</b>, for 15 minutes. Your calendar will show it in your own time zone.</p>
      <DiaryButtons diary={{ google: googleLink(event), outlook: outlookLink(event), file: `/demo/diary.ics?t=${diaryToken(start, e.CRON_SECRET!)}` }} />
    </section></DemoShell>
  )
}
