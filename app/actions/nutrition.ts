'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { isoDate, uuid } from '@/lib/app/context'
import { processPhoto } from '@/lib/app/photo-image'
import { PHOTO_MAX_BYTES } from '@/lib/app/photo-check'
import { optionalNumber } from '@/lib/app/nutrition'

type R = { ok: true; id?: string } | { ok: false; error: string }
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const hex = (b: Buffer) => `\\x${b.toString('hex')}`

// The client adds or edits a meal. Every number is optional: an empty box means "not logged", never zero.
export async function saveMeal(ws: string, form: FormData): Promise<R> {
  const id = String(form.get('id') ?? '') || null
  const date = String(form.get('date') ?? ''), time = String(form.get('time') ?? ''), name = String(form.get('name') ?? '').trim()
  if (!uuid.safeParse(ws).success || (id && !uuid.safeParse(id).success) || !isoDate.safeParse(date).success || !hhmm.safeParse(time).success)
    return { ok: false, error: 'Check the date and time.' }
  if (!name || name.length > 80) return { ok: false, error: 'Give the meal a name of up to 80 characters.' }
  const kcal = optionalNumber(form.get('kcal'), 5000, true), p = optionalNumber(form.get('protein'), 500)
  const c = optionalNumber(form.get('carbs'), 800), f = optionalNumber(form.get('fat'), 400)
  if ([kcal, p, c, f].includes('invalid')) return { ok: false, error: 'Use whole calories up to 5,000 and grams from 0 (or leave a box empty).' }
  const note = String(form.get('note') ?? '').trim()
  if (note.length > 500) return { ok: false, error: 'Keep the note to 500 characters.' }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_meal', { ws, meal: id, p_date: date, p_time: time, p_name: name, p_kcal: kcal, p_protein: p, p_carbs: c, p_fat: f, p_note: note || null })
  if (error) return { ok: false, error: friendlyError(error.message) }
  const mealId = data as string
  const file = form.get('photo')
  if (file instanceof File && file.size > 0) {
    if (file.size > PHOTO_MAX_BYTES) return { ok: false, error: 'The meal is saved, but that photo is too large.' }
    const r = await processPhoto(new Uint8Array(await file.arrayBuffer()))
    if (!r.ok) return { ok: false, error: `The meal is saved, but ${r.error.charAt(0).toLowerCase()}${r.error.slice(1)}` }
    const { error: pe } = await supabase.rpc('set_meal_photo', { ws, meal: mealId, p_image: hex(r.set.image), p_thumb: hex(r.set.thumb) })
    if (pe) return { ok: false, error: friendlyError(pe.message) }
  } else if (form.get('removePhoto') === '1' && id) {
    const { error: pe } = await supabase.rpc('set_meal_photo', { ws, meal: mealId, p_image: null, p_thumb: null })
    if (pe) return { ok: false, error: friendlyError(pe.message) }
  }
  revalidatePath(`/c/${ws}/nutrition`)
  return { ok: true, id: mealId }
}

export async function deleteMeal(ws: string, id: string): Promise<R> {
  if (!z.object({ ws: uuid, id: uuid }).safeParse({ ws, id }).success) return { ok: false, error: friendlyError('meal_not_found') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('delete_meal', { ws, meal: id })
  if (error) return { ok: false, error: friendlyError(error.message) }
  if (!data) return { ok: false, error: 'That meal was already removed.' }
  revalidatePath(`/c/${ws}/nutrition`)
  return { ok: true }
}

// The coach's feedback on one meal. The client sees it under the meal.
export async function commentMeal(ws: string, client: string, meal: string, note: string): Promise<R> {
  if (!z.object({ ws: uuid, client: uuid, meal: uuid }).safeParse({ ws, client, meal }).success) return { ok: false, error: friendlyError('meal_not_found') }
  if (note.length > 1000) return { ok: false, error: 'Keep feedback to 1,000 characters.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('comment_meal', { ws, meal, p_note: note })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}/clients/${client}`)
  return { ok: true }
}

// The coach's daily targets for a client, from today. All boxes empty removes them.
export async function setNutritionTargets(ws: string, client: string, starts: string, form: FormData): Promise<R> {
  if (!z.object({ ws: uuid, client: uuid, starts: isoDate }).safeParse({ ws, client, starts }).success) return { ok: false, error: 'Something went wrong. Please try again.' }
  const kcal = optionalNumber(form.get('kcal'), 10000, true), p = optionalNumber(form.get('protein'), 1000)
  const c = optionalNumber(form.get('carbs'), 1500), f = optionalNumber(form.get('fat'), 600)
  if ([kcal, p, c, f].includes('invalid') || (typeof kcal === 'number' && kcal < 500))
    return { ok: false, error: 'Use calories from 500 to 10,000 and grams from 0, or leave a box empty.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_nutrition_targets', { client, p_kcal: kcal, p_protein: p, p_carbs: c, p_fat: f, starts })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}/clients/${client}`)
  return { ok: true }
}

// ---------- MyFitnessPal ----------
const amount = (top: number) => z.number().min(0).max(top).nullable()
const diary = z.array(z.object({ date: isoDate, meal: z.string().trim().min(1).max(60), kcal: amount(20000), protein_g: amount(2000), carbs_g: amount(3000), fat_g: amount(2000) })).min(1).max(2500)

// Saves days read from a MyFitnessPal export, replacing those days. `client` is null when clients do it themselves.
export async function importNutrition(ws: string, client: string | null, items: z.infer<typeof diary>): Promise<R> {
  const p = z.object({ ws: uuid, client: uuid.nullable(), items: diary }).safeParse({ ws, client, items })
  if (!p.success) return { ok: false, error: friendlyError('import_file_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('import_nutrition', p.data)
  if (error) return { ok: false, error: friendlyError(error.message) }
  refreshIntake(p.data.ws, client)
  return { ok: true }
}

export async function clearNutritionImport(ws: string, client: string | null): Promise<R> {
  const p = z.object({ ws: uuid, client: uuid.nullable() }).safeParse({ ws, client })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('clear_nutrition_import', p.data)
  if (error) return { ok: false, error: friendlyError(error.message) }
  refreshIntake(p.data.ws, client)
  return { ok: true }
}

function refreshIntake(ws: string, client: string | null) {
  if (client) revalidatePath(`/coach/${ws}/clients/${client}`)
  else revalidatePath(`/c/${ws}`, 'layout')
}
