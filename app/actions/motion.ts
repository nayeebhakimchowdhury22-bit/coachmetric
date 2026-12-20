'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { MUSCLES, EQUIPMENT } from '@/lib/app/exercises'

// Exercise animation library. The database checks the caller again on every call (platform admin for imports and
// reviews, workspace owner for hiding) and keeps every new animation pending until reviewed.
type R<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
const cid = z.string().regex(/^cm_[0-9a-f]{16}$/)
const str = (n: number) => z.string().max(n).nullable()

const catalogueRows = z.array(z.object({
  exercise_id: cid, name: z.string().trim().min(1).max(60), category: str(40), level: str(20), target: str(160),
  muscle_group: z.enum(MUSCLES), equipment: z.enum(EQUIPMENT), equipment_detail: str(60), flag: str(40),
})).min(1).max(600)
const manifestRows = z.array(z.object({
  exercise_id: z.string().max(40), status: z.string().max(30), profile: str(40), gear: str(40), muscle: str(60), cue: str(300), asset: str(200),
})).min(1).max(1600)

export type CatalogueResult = { added: number; updated: number; unchanged: number; invalid: string[] }
export type ManifestResult = { added: number; unchanged: number; unrendered: number; unmatched: string[]; invalid: string[]; renderer: number }

export async function importCatalogue(rows: unknown): Promise<R<CatalogueResult>> {
  const p = catalogueRows.safeParse(rows)
  if (!p.success) return { ok: false, error: friendlyError('motion_import_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('import_exercise_catalogue', { rows: p.data })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath('/admin/motion', 'layout')
  return { ok: true, data: data as CatalogueResult }
}

export async function uploadRenderer(vector: string, press: string): Promise<R<number>> {
  const p = z.object({ v: z.string().min(100).max(400000), p: z.string().min(100).max(200000) }).safeParse({ v: vector, p: press })
  if (!p.success) return { ok: false, error: friendlyError('motion_renderer_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('upload_motion_renderer', { vector_js: p.data.v, press_js: p.data.p })
  if (error) return { ok: false, error: friendlyError(error.message) }
  return { ok: true, data: data as number }
}

export async function importManifest(rows: unknown): Promise<R<ManifestResult>> {
  const p = manifestRows.safeParse(rows)
  if (!p.success) return { ok: false, error: friendlyError('motion_import_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('import_motion_manifest', { rows: p.data })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath('/admin/motion', 'layout')
  return { ok: true, data: data as ManifestResult }
}

export async function reviewMotion(asset: string, decision: 'approved' | 'rejected', note: string): Promise<R> {
  const p = z.object({ a: z.uuid(), d: z.enum(['approved', 'rejected']), n: z.string().max(500) }).safeParse({ a: asset, d: decision, n: note })
  if (!p.success) return { ok: false, error: friendlyError('motion_review_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('review_motion', { asset: p.data.a, decision: p.data.d, note: p.data.n.trim() || null })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath('/admin/motion', 'layout')
  return { ok: true }
}

export async function setMotionHidden(ws: string, catalogueId: string, hidden: boolean): Promise<R> {
  const p = z.object({ ws: z.uuid(), c: cid, h: z.boolean() }).safeParse({ ws, c: catalogueId, h: hidden })
  if (!p.success) return { ok: false, error: friendlyError('motion_not_found') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_motion_hidden', { ws: p.data.ws, catalogue_id: p.data.c, hidden: p.data.h })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/exercises`, 'layout')
  return { ok: true }
}
