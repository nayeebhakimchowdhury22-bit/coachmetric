import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { env } from '@/lib/env'

export const dynamic = 'force-dynamic'

// Apple Health and Health Connect readings, sent by the CoachMetric phone app signed in as the client
// (their own Supabase access token as a bearer token). The database checks the person, the connection,
// what they chose to import, and every value's range; this route only checks the shape and size.
const row = z.object({
  metric: z.string().max(32), value: z.number().finite().nullable(), original_value: z.number().finite().nullable().optional(),
  original_unit: z.string().max(20).nullable().optional(), at: z.iso.datetime({ offset: true }), end: z.iso.datetime({ offset: true }).nullable().optional(),
  offset: z.number().int().min(-840).max(840).nullable().optional(), tz: z.string().max(64).optional(), date: z.iso.date(),
  record: z.string().min(1).max(200), updated: z.iso.datetime({ offset: true }).nullable().optional(),
  quality: z.enum(['valid', 'pending', 'unscorable', 'calibrating']).optional(), device: z.string().max(80).nullable().optional(),
  details: z.record(z.string(), z.unknown()).nullable().optional(),
})
const body = z.object({ ws: z.uuid(), connection: z.uuid(), rows: z.array(row).max(1000), deleted: z.array(z.string().min(1).max(200)).max(500).optional() })

export async function POST(request: Request) {
  const auth = request.headers.get('authorization')
  if (!auth?.startsWith('Bearer ') || auth.length > 4000) return Response.json({ error: 'unauthorised' }, { status: 401 })
  const len = Number(request.headers.get('content-length') ?? 0)
  if (len > 1_000_000) return Response.json({ error: 'too_large' }, { status: 413 })
  const p = body.safeParse(await request.json().catch(() => null))
  if (!p.success) return Response.json({ error: 'invalid' }, { status: 400 })
  const e = env()
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: auth } },
  })
  const { data: claims } = await db.auth.getClaims(auth.slice(7))
  if (!claims?.claims?.sub) return Response.json({ error: 'unauthorised' }, { status: 401 })
  const { data, error } = await db.rpc('wearable_native_ingest', { ws: p.data.ws, connection: p.data.connection, rows: p.data.rows, deleted: p.data.deleted ?? null })
  if (error) return Response.json({ error: /forbidden|not_found/.test(error.message) ? 'not_found' : /rate_limited/.test(error.message) ? 'rate_limited' : 'failed' },
    { status: /rate_limited/.test(error.message) ? 429 : /forbidden|not_found/.test(error.message) ? 404 : 400 })
  return Response.json((data as unknown[])?.[0] ?? {}, { headers: { 'Cache-Control': 'no-store' } })
}
