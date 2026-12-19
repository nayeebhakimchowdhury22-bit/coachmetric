'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { isoDate, uuid } from '@/lib/app/context'
import { processPhoto } from '@/lib/app/photo-image'
import { PHOTO_MAX_BYTES, isPose } from '@/lib/app/photo-check'

type R = { ok: true } | { ok: false; error: string }

// A client adds (or replaces) one progress photo. The browser shrinks it first; here it is checked and redrawn
// (lib/app/photo-image.ts), and the database checks the result again.
export async function savePhoto(ws: string, date: string, pose: string, form: FormData): Promise<R> {
  if (!uuid.safeParse(ws).success || !isoDate.safeParse(date).success || !isPose(pose)) return { ok: false, error: friendlyError('photo_invalid') }
  const file = form.get('photo')
  if (!(file instanceof File)) return { ok: false, error: 'Choose a photo.' }
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, error: 'That photo is too large. Try again.' }
  const r = await processPhoto(new Uint8Array(await file.arrayBuffer()))
  if (!r.ok) return r
  const hex = (b: Buffer) => `\\x${b.toString('hex')}`
  const supabase = await userClient()
  const { error } = await supabase.rpc('save_progress_photo', {
    ws, p_date: date, p_pose: pose, p_image: hex(r.set.image), p_thumb: hex(r.set.thumb), p_width: r.set.width, p_height: r.set.height,
  })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${ws}`, 'layout')
  return { ok: true }
}

export async function deletePhoto(ws: string, id: string): Promise<R> {
  const p = z.object({ ws: uuid, id: uuid }).safeParse({ ws, id })
  if (!p.success) return { ok: false, error: friendlyError('photo_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('delete_progress_photo', { ws, photo: id })
  if (error) return { ok: false, error: friendlyError(error.message) }
  if (!data) return { ok: false, error: 'That photo was already removed.' }
  revalidatePath(`/c/${ws}`, 'layout')
  return { ok: true }
}
