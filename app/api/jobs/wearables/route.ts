import { env } from '@/lib/env'
import { tokenMatches } from '@/lib/email/job'
import { runWearableJob } from '@/lib/wearables/engine'
import { wearableDeps } from '@/lib/wearables/server'

// Scheduled by Vercel Cron (vercel.json), "Authorization: Bearer <CRON_SECRET>". Works off queued webhook
// events, then connections that are due (6 hours after their last success, sooner after a failure with
// backoff), within a time budget; whatever is left waits for the next run. Then applies retention.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const e = env()
  const auth = request.headers.get('authorization')
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!e.CRON_SECRET) return Response.json({ error: 'not_configured' }, { status: 503 })
  if (!tokenMatches(token, e.CRON_SECRET)) return Response.json({ error: 'unauthorised' }, { status: 401 })
  const deps = wearableDeps()
  if (!deps) return Response.json({ skipped: 'wearables_not_configured' }, { headers: { 'Cache-Control': 'no-store' } })
  try {
    const summary = await runWearableJob(deps, 45_000)
    const retention = await deps.rpc('job_wearable_retention', { token: deps.token })
    // Counts only.
    console.info('wearable job', { ...summary, retention: retention.data })
    return Response.json({ ...summary, retention: retention.data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('wearable job failed', { step: err instanceof Error ? err.message.slice(0, 60) : 'unknown' })
    return Response.json({ error: 'job_failed' }, { status: 500 })
  }
}
