import { userClient } from '@/lib/supabase/server'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

// The client's own device data as JSON (connections, choices, consent history, readings, sync history; never tokens).
export async function GET(_req: Request, { params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  if (!z.uuid().safeParse(ws).success) return new Response('Not found', { status: 404 })
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('export_my_wearable_data', { ws })
  if (error) return new Response(/rate_limited/.test(error.message) ? 'Too many downloads. Try again later.' : 'Not found', { status: /rate_limited/.test(error.message) ? 429 : 404 })
  return new Response(JSON.stringify(data, null, 2), { headers: { 'content-type': 'application/json; charset=utf-8',
    'content-disposition': `attachment; filename="coachmetric-device-data-${new Date().toISOString().slice(0, 10)}.json"`, 'cache-control': 'no-store' } })
}
