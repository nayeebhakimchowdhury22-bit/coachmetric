import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { INTAKE_BUCKET } from '@/lib/app/intake-files'

// One document attached to the intake, for the coach or a client who was given it. The access rules decide on every
// request, and Storage checks again when signing. Answers with a redirect to a link that lasts two minutes.
export const dynamic = 'force-dynamic'
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } })

export async function GET(_req: Request, { params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!z.uuid().safeParse(ws).success || !z.uuid().safeParse(id).success) return notFound()
  const supabase = await userClient()
  const { data: f } = await supabase.from('intake_files').select('name, object_path').eq('workspace_id', ws).eq('id', id).eq('status', 'ready').maybeSingle()
  if (!f) return notFound()
  // Always a download under its own name, never opened as a page.
  const { data, error } = await supabase.storage.from(INTAKE_BUCKET).createSignedUrl(f.object_path, 120, { download: f.name })
  if (error || !data?.signedUrl) return notFound()
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, 'Cache-Control': 'private, no-store, max-age=0', 'Referrer-Policy': 'no-referrer' } })
}
