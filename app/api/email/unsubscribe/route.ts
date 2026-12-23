import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { readStopToken } from '@/lib/email/unsubscribe'

// Switches one kind of optional email off for the person the signed link names (lib/email/unsubscribe.ts).
// POST only: link checkers open every address in an email, and opening one must not unsubscribe anybody.
export const dynamic = 'force-dynamic'

const go = (path: string) => new Response(null, { status: 303, headers: { Location: `${env().APP_ORIGIN.replace(/\/+$/, '')}${path}`, 'Cache-Control': 'no-store' } })
const token = (request: Request) => new URL(request.url).searchParams.get('t')

export async function POST(request: Request) {
  const e = env()
  const t = token(request)
  const who = readStopToken(t, e.CRON_SECRET)
  // A mail app sends "List-Unsubscribe=One-Click" and wants a plain answer; our own page's button wants a page back.
  const page = (await request.text().catch(() => '')).startsWith('from=page')
  if (!who) return page ? go('/unsubscribe') : new Response(null, { status: 400 })
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await db.rpc('job_stop_emails', { token: e.CRON_SECRET, person: who.person, what: who.kind })
  if (error) {
    console.error('unsubscribe failed', { code: error.code })
    return page ? go(`/unsubscribe?t=${t}&s=failed`) : new Response(null, { status: 500 })
  }
  return page ? go(`/unsubscribe?t=${t}&s=done`) : new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store' } })
}

// Some mail apps open the address instead of posting to it: show the page that asks.
export function GET(request: Request) {
  return go(`/unsubscribe?t=${encodeURIComponent(token(request) ?? '')}`)
}
