import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { frameCsp, frameHtml, type FrameRecord } from '@/lib/app/motion'

// One exercise animation, as a self-contained document for a sandboxed iframe on this site. The database decides
// who may play which version on every request (motion_frame): clients and coaches get the live approved version
// for their workspace only, a platform admin gets any version to review it ("review" in place of a workspace).
// Nothing is fetched by the frame; it has no same-origin access, no network and can't navigate.
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } })

export async function GET(_req: Request, { params }: { params: Promise<{ ws: string; asset: string }> }) {
  const { ws, asset } = await params
  const wsOk = ws === 'review' || z.uuid().safeParse(ws).success
  if (!wsOk || !z.uuid().safeParse(asset).success) return notFound()
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('motion_frame', { ws: ws === 'review' ? null : ws, asset })
  const r = data as FrameRecord | null
  if (error || !r || typeof r.vector_js !== 'string' || typeof r.press_js !== 'string') return notFound()
  const nonce = btoa(crypto.randomUUID())
  return new Response(frameHtml(r, nonce), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store, max-age=0',
      'Content-Security-Policy': frameCsp(nonce), 'X-Frame-Options': 'SAMEORIGIN', 'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer',
    },
  })
}
