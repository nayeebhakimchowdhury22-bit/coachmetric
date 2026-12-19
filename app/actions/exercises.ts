'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { MUSCLES, EQUIPMENT } from '@/lib/app/exercises'

// CM10 exercise catalogue. The database checks ownership again and keeps built-ins read-only.
const uuid = z.uuid()
type R = { ok: true; id?: string; count?: number } | { ok: false; error: string }

const fields = z.object({
  name: z.string().trim().min(1).max(60),
  aliases: z.array(z.string().trim().max(60)).max(8),
  muscle: z.enum(MUSCLES), equipment: z.enum(EQUIPMENT),
  cues: z.string().max(600), instructions: z.string().max(1500),
  video: z.string().trim().max(300).refine((v) => v === '' || /^https:\/\/[^\s<>"]{4,}$/.test(v), 'link'),
})
export type ExerciseInput = z.infer<typeof fields>

export async function saveExercise(ws: string, id: string | null, input: ExerciseInput): Promise<R> {
  const p = z.object({ ws: uuid, id: uuid.nullable(), f: fields }).safeParse({ ws, id, f: input })
  if (!p.success) return { ok: false, error: p.error.issues.some((i) => i.message === 'link') ? friendlyError('exercise_link_invalid') : friendlyError('exercise_fields_invalid') }
  const f = p.data.f
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_exercise', { ws: p.data.ws, ex: p.data.id, name: f.name, aliases: f.aliases.filter(Boolean),
    muscle: f.muscle, equipment: f.equipment, cues: f.cues || null, instructions: f.instructions || null, video_url: f.video || null })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/exercises`, 'layout')
  return { ok: true, id: data as string }
}

export async function setFavourites(ws: string, ids: string[], on: boolean): Promise<R> {
  const p = z.object({ ws: uuid, ids: z.array(uuid).min(1).max(100), on: z.boolean() }).safeParse({ ws, ids, on })
  if (!p.success) return { ok: false, error: friendlyError('selection_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('set_exercise_favourites', { ws: p.data.ws, ids: p.data.ids, on_off: p.data.on })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/exercises`, 'layout')
  return { ok: true, count: data as number }
}

export async function archiveExercise(ws: string, id: string, archived: boolean): Promise<R> {
  const p = z.object({ ws: uuid, id: uuid, a: z.boolean() }).safeParse({ ws, id, a: archived })
  if (!p.success) return { ok: false, error: friendlyError('exercise_not_found') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('archive_exercise', { ws: p.data.ws, ex: p.data.id, archived: p.data.a })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/exercises`, 'layout')
  return { ok: true }
}

export async function setReview(ws: string, id: string, needsReview: boolean): Promise<R> {
  const p = z.object({ ws: uuid, id: uuid, n: z.boolean() }).safeParse({ ws, id, n: needsReview })
  if (!p.success) return { ok: false, error: friendlyError('exercise_not_found') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_exercise_review', { ws: p.data.ws, ex: p.data.id, status: p.data.n ? 'needs_review' : 'ok' })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/exercises`, 'layout')
  return { ok: true }
}
