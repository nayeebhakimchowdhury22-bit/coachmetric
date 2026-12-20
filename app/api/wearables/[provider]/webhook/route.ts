import { after } from 'next/server'
import { env } from '@/lib/env'
import { isProvider } from '@/lib/wearables/catalogue'
import { verifyWhoopSignature } from '@/lib/wearables/providers/whoop'
import { processWebhooks } from '@/lib/wearables/engine'
import { wearableDeps } from '@/lib/wearables/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Provider notifications. The signature is checked against the raw body before anything else; an old
// timestamp is refused (replay); the event is queued once (providers retry, so the same trace id is ignored)
// and acknowledged straight away. The work happens after the response, and anything unfinished stays queued
// for the scheduled job. Nothing from the body is logged.
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  if (!isProvider(provider) || provider !== 'whoop') return new Response(null, { status: 404 })
  const e = env()
  const deps = wearableDeps()
  if (!deps || !e.WHOOP_CLIENT_SECRET) return new Response(null, { status: 503 })
  const body = await request.text()
  if (body.length > 10_000) return new Response(null, { status: 413 })
  const ok = verifyWhoopSignature({ secret: e.WHOOP_CLIENT_SECRET, signature: request.headers.get('x-whoop-signature'),
    timestamp: request.headers.get('x-whoop-signature-timestamp'), body })
  if (!ok) return new Response(null, { status: 401 })
  let ev: { user_id?: number | string; id?: string | number; type?: string; trace_id?: string }
  try { ev = JSON.parse(body) } catch { return new Response(null, { status: 400 }) }
  if (!ev.type || ev.user_id === undefined || ev.id === undefined) return new Response(null, { status: 400 })
  const key = ev.trace_id ? `trace:${ev.trace_id}` : `${ev.type}:${ev.id}:${request.headers.get('x-whoop-signature-timestamp')}`
  const r = await deps.rpc('job_wearable_webhook_in', { token: deps.token, p_provider: 'whoop', p_key: key, p_user: String(ev.user_id), p_type: ev.type, p_object: String(ev.id) })
  if (r.error) return new Response(null, { status: 500 }) // WHOOP retries
  if (r.data) after(async () => { try { await processWebhooks(deps, Date.now() + 20_000, 5) } catch { /* left queued */ } })
  return new Response(null, { status: 204 })
}
