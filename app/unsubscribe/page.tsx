import type { Metadata } from 'next'
import Link from 'next/link'
import { AuthFrame } from '@/components/AuthFrame'
import { env } from '@/lib/env'
import { readStopToken } from '@/lib/email/unsubscribe'
import { CONTACT } from '@/lib/legal'

export const metadata: Metadata = { title: 'Unsubscribe', robots: { index: false }, referrer: 'no-referrer' }
const WHAT = { updates: 'emails about messages, check-in replies and the noticeboard', reminders: 'check-in reminder emails' }

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams
  const t = typeof q.t === 'string' ? q.t : ''
  const who = readStopToken(t, env().CRON_SECRET)
  if (!who) return (
    <AuthFrame title="This link doesn’t work" intro={<p>Sign in and switch the emails off under Settings, or write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a> and we’ll do it for you.</p>}>
      <Link className="btn" href="/sign-in">Sign in</Link>
    </AuthFrame>
  )
  if (q.s === 'done') return (
    <AuthFrame title="You’re unsubscribed" intro={<p>We won’t send you {WHAT[who.kind]}. You can switch them back on under Settings.</p>}>
      <Link className="btn secondary" href="/sign-in">Open CoachMetric</Link>
    </AuthFrame>
  )
  return (
    <AuthFrame title="Unsubscribe?" intro={<p>We’ll stop sending you {WHAT[who.kind]}. Everything still shows in the app.</p>}>
      {q.s === 'failed' ? <p className="error" role="alert">That didn’t work. Please try again.</p> : null}
      <form method="post" action={`/api/email/unsubscribe?t=${t}`}>
        <input type="hidden" name="from" value="page" />
        <button className="btn" type="submit">Unsubscribe</button>
      </form>
    </AuthFrame>
  )
}
