import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { VIDEO_BUCKET } from '@/lib/app/video'

// One reply video, for the workspace owner or for the client once the reply is sent (the database checks the
// caller on every request, and Storage checks again when signing). Answers with a redirect to a link that lasts
// two minutes; the player comes back here for each part it loads, so a link never needs to last longer.
// Nothing is cached, and no address works signed out.
export const dynamic = 'force-dynamic'
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } })

export async function GET(_req: Request, { params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!z.uuid().safeParse(ws).success || !z.uuid().safeParse(id).success) return notFound()
  const supabase = await userClient()
  const { data: path, error } = await supabase.rpc('checkin_video_path', { ws, video: id })
  if (error || typeof path !== 'string' || !path) return notFound()
  const { data, error: signError } = await supabase.storage.from(VIDEO_BUCKET).createSignedUrl(path, 120)
  if (signError || !data?.signedUrl) return notFound()
  return new Response(null, {
    status: 302,
    headers: { Location: data.signedUrl, 'Cache-Control': 'private, no-store, max-age=0', 'Referrer-Policy': 'no-referrer' },
  })
}
