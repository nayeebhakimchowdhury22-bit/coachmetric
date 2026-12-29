'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { LOGO_MAX_BYTES } from '@/lib/app/logo-check'
import { processLogo } from '@/lib/app/logo-image'

// CM19 settings. The database checks ownership, values and the branding revision again.
const uuid = z.uuid()
const hex = z.string().regex(/^#[0-9a-f]{6}$/)
type R = { ok: true } | { ok: false; error: string }

export async function saveProfile(ws: string, input: { displayName: string; businessName: string; timeZone: string }): Promise<R> {
  const p = z.object({
    ws: uuid,
    displayName: z.string().trim().min(1, 'display_name_invalid').max(80, 'display_name_invalid'),
    businessName: z.string().trim().max(80, 'business_name_invalid'),
    timeZone: z.string().min(1, 'time_zone_invalid').max(64, 'time_zone_invalid'),
  }).safeParse({ ws, ...input })
  if (!p.success) return { ok: false, error: friendlyError(p.error.issues[0]?.message) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('save_profile', { ws: p.data.ws, p_display_name: p.data.displayName, p_business_name: p.data.businessName, p_time_zone: p.data.timeZone })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}

const brandPatch = z.object({
  brand_color: hex, dark_accent: hex.nullable(), brand_on_dashboard: z.boolean(),
  invite_theme: z.enum(['brand', 'plain']), invite_reply_to: z.boolean(),
}).partial().strict().refine((o) => Object.keys(o).length > 0)
export type BrandPatch = z.infer<typeof brandPatch>

export async function saveBranding(ws: string, patch: BrandPatch, revision: number):
  Promise<{ ok: true; revision: number } | { ok: false; error: string; conflict?: boolean }> {
  const p = z.object({ ws: uuid, patch: brandPatch, revision: z.number().int().min(1) }).safeParse({ ws, patch, revision })
  if (!p.success) return { ok: false, error: friendlyError('branding_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_branding', { ws: p.data.ws, patch: p.data.patch, expected_revision: p.data.revision })
  if (error) return { ok: false, error: friendlyError(error.message), conflict: error.message.includes('branding_conflict') }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true, revision: data as number }
}

export async function savePreferences(ws: string, units: string): Promise<R> {
  const p = z.object({ ws: uuid, units: z.enum(['metric', 'imperial']) }).safeParse({ ws, units })
  if (!p.success) return { ok: false, error: friendlyError('preferences_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('save_preferences', { ws: p.data.ws, p_units: p.data.units })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}

// Logo upload. The file is checked and redrawn here (lib/app/logo-image.ts); the database checks the result again.
export async function uploadLogo(ws: string, form: FormData): Promise<{ ok: true; version: string } | { ok: false; error: string }> {
  if (!uuid.safeParse(ws).success) return { ok: false, error: friendlyError('logo_invalid') }
  const file = form.get('logo')
  if (!(file instanceof File)) return { ok: false, error: 'Choose a logo file.' }
  if (file.size > LOGO_MAX_BYTES) return { ok: false, error: 'That file is over 2 MB. Use a smaller logo.' }
  const r = await processLogo(new Uint8Array(await file.arrayBuffer()))
  if (!r.ok) return r
  const hex = (b: Buffer) => `\\x${b.toString('hex')}`
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_logo', {
    ws, p_logo: hex(r.set.logo), p_icon_192: hex(r.set.icon192), p_icon_512: hex(r.set.icon512), p_icon_180: hex(r.set.icon180),
  })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}`, 'layout')
  revalidatePath(`/c/${ws}`, 'layout')
  return { ok: true, version: data as string }
}

export async function removeLogo(ws: string): Promise<R> {
  if (!uuid.safeParse(ws).success) return { ok: false, error: friendlyError('logo_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('remove_logo', { ws })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}`, 'layout')
  revalidatePath(`/c/${ws}`, 'layout')
  return { ok: true }
}

// Nutrition on or off for the whole workspace: the coach's pages and every client's portal.
export async function setNutrition(ws: string, on: boolean): Promise<R> {
  const p = z.object({ ws: uuid, on: z.boolean() }).safeParse({ ws, on })
  if (!p.success) return { ok: false, error: friendlyError('preferences_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_nutrition', { ws: p.data.ws, p_on: p.data.on })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}
