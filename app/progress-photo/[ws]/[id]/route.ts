import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'

// One progress photo, for the client it belongs to or the workspace owner (the database checks the caller on
// every request). Never cached by browsers or shared caches, never framed, and no address works signed out.
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } })

export async function GET(req: Request, { params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!z.uuid().safeParse(ws).success || !z.uuid().safeParse(id).success) return notFound()
  const size = new URL(req.url).searchParams.get('s') === 'thumb' ? 'thumb' : 'full'
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('progress_photo', { ws, photo: id, p_size: size })
  if (error || typeof data !== 'string' || !data) return notFound()
  const bytes = Buffer.from(data, 'base64')
  if (bytes.subarray(0, 4).toString('latin1') !== 'RIFF' || bytes.subarray(8, 12).toString('latin1') !== 'WEBP') return notFound()
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'image/webp', 'Content-Length': String(bytes.length), 'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Disposition': 'inline', 'Referrer-Policy': 'no-referrer',
    },
  })
}
