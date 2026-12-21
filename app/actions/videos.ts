'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { env } from '@/lib/env'
import { VIDEO_BUCKET, VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS, signedUploadUrl } from '@/lib/app/video'
import { drainVideoPurge } from '@/lib/app/video-server'

// Video check-in replies. Every step is checked again in the database (owner of the workspace, with MFA, and
// the check-in has no reply yet). The video itself never passes through this server: the browser uploads it
// straight to the private Storage bucket with a one-off link that only works for this video's address.
const uuid = z.uuid()
type Fail = { ok: false; error: string }

const startSchema = z.object({
  ws: uuid, c: uuid,
  mime: z.enum(['video/mp4', 'video/webm']),
  size: z.number().int().min(1000).max(VIDEO_MAX_BYTES),
  duration: z.number().int().min(1).max(VIDEO_MAX_SECONDS),
  kind: z.enum(['camera', 'screen', 'upload']),
})

export async function startVideo(ws: string, checkinId: string, f: { mime: string; size: number; duration: number; kind: string }):
  Promise<{ ok: true; id: string; uploadUrl: string } | Fail> {
  const p = startSchema.safeParse({ ws, c: checkinId, mime: f.mime, size: f.size, duration: Math.max(1, Math.round(f.duration)), kind: f.kind })
  if (!p.success) return { ok: false, error: friendlyError('video_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('begin_checkin_video', { checkin: p.data.c, p_mime: p.data.mime, p_size: p.data.size, p_duration: p.data.duration, p_kind: p.data.kind })
  if (error) return { ok: false, error: friendlyError(error.message) }
  const v = data as { id: string; path: string }
  const signed = await supabase.storage.from(VIDEO_BUCKET).createSignedUploadUrl(v.path)
  if (signed.error || !signed.data) return { ok: false, error: friendlyError(undefined) }
  const uploadUrl = /^https?:\/\//.test(signed.data.signedUrl) ? signed.data.signedUrl : signedUploadUrl(env().NEXT_PUBLIC_SUPABASE_URL, v.path, signed.data.token)
  return { ok: true, id: v.id, uploadUrl }
}

export async function finishVideo(ws: string, videoId: string): Promise<{ ok: true; video: { id: string; duration_s: number; size_bytes: number } } | Fail> {
  const p = z.object({ ws: uuid, v: uuid }).safeParse({ ws, v: videoId })
  if (!p.success) return { ok: false, error: friendlyError('video_missing') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('finish_checkin_video', { video: p.data.v })
  if (error) return { ok: false, error: friendlyError(error.message) }
  // A video this one replaced leaves its file behind in the queue: remove it now.
  await drainVideoPurge(supabase, p.data.ws)
  return { ok: true, video: data as { id: string; duration_s: number; size_bytes: number } }
}

// Removes the video (the reply can then go without one) and deletes its file straight away.
export async function removeVideo(ws: string, videoId: string, checkinId?: string): Promise<{ ok: true } | Fail> {
  const p = z.object({ ws: uuid, v: uuid }).safeParse({ ws, v: videoId })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('remove_checkin_video', { video: p.data.v })
  if (error) return { ok: false, error: friendlyError(error.message) }
  await drainVideoPurge(supabase, p.data.ws)
  if (checkinId && uuid.safeParse(checkinId).success) revalidatePath(`/coach/${p.data.ws}/review/${checkinId}`)
  return { ok: true }
}
