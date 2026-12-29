import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { runEmailJob, tokenMatches } from '@/lib/email/job'
import { runDemoEmails } from '@/lib/email/demo'

// Called by Vercel Cron (see vercel.json) with "Authorization: Bearer <CRON_SECRET>".
// The same secret is the job token the database checks, so nothing else can run the job.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const e = env()
  const auth = request.headers.get('authorization')
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!e.CRON_SECRET) return Response.json({ error: 'not_configured' }, { status: 503 })
  if (!tokenMatches(token, e.CRON_SECRET)) return Response.json({ error: 'unauthorised' }, { status: 401 })

  // Public key, no session: the job functions are the only thing this client can usefully call.
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  // The every-minute run only sends what is already waiting (messages, check-in replies, retries). The fixed runs also
  // look for reminders that are due, which depends on the hour they run at.
  const reminders = new URL(request.url).searchParams.get('run') !== 'waiting'
  // Demo bookings from the website. On its own, so a fault here never holds up the app's emails.
  try {
    const demo = await runDemoEmails({
      rpc: async (fn, args) => await db.rpc(fn, args), secret: e.CRON_SECRET, origin: e.APP_ORIGIN,
      apiKey: e.RESEND_API_KEY, from: e.EMAIL_FROM, meeting: e.DEMO_MEETING_URL, pauseMs: 550,
    })
    if (demo.claimed) console.info('demo emails', demo)
  } catch (err) {
    console.error('demo emails failed', { step: err instanceof Error ? err.message : 'unknown' })
  }
  try {
    const summary = await runEmailJob({
      rpc: async (fn, args) => await db.rpc(fn, args),
      token: e.CRON_SECRET, origin: e.APP_ORIGIN, apiKey: e.RESEND_API_KEY, from: e.EMAIL_FROM, reminders, pauseMs: 550, storage: e.NEXT_PUBLIC_SUPABASE_URL,
    })
    // Counts only. This line is what the founder checks in Vercel logs.
    // The every-minute run stays quiet when there was nothing to send.
    if (reminders || summary.claimed) console.info('email job', summary)
    return Response.json(summary, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('email job failed', { step: err instanceof Error ? err.message : 'unknown' })
    return Response.json({ error: 'job_failed' }, { status: 500 })
  }
}
