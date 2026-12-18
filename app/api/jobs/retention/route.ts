import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { tokenMatches } from '@/lib/email/job'

// Daily retention run (Vercel Cron, see vercel.json), authenticated like the email job.
// The database only deletes when the founder has switched app_controls.retention_delete on;
// until then every run is a report of what would be due ("paused"). Counts only, no personal data.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const e = env()
  const auth = request.headers.get('authorization')
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!e.CRON_SECRET) return Response.json({ error: 'not_configured' }, { status: 503 })
  if (!tokenMatches(token, e.CRON_SECRET)) return Response.json({ error: 'unauthorised' }, { status: 401 })
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db.rpc('job_retention', { token: e.CRON_SECRET, apply: true })
  if (error) {
    console.error('retention job failed', { code: error.code })
    return Response.json({ error: 'job_failed' }, { status: 500 })
  }
  console.info('retention job', data)
  return Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
}
