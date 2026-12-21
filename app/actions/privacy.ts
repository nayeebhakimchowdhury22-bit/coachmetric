'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { drainVideoPurge } from '@/lib/app/video-server'
import { friendlyError } from '@/lib/validation'

// Privacy actions. The database checks who may do each one; these only validate input.
type R = { ok: true } | { ok: false; error: string }
const uuid = z.uuid()

export async function submitRequest(ws: string, kind: string): Promise<R> {
  const p = z.object({ ws: uuid, k: z.enum(['access', 'erasure', 'rectification', 'restriction', 'objection']) }).safeParse({ ws, k: kind })
  if (!p.success) return { ok: false, error: friendlyError('request_kind_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('submit_rights_request', { ws: p.data.ws, kind: p.data.k })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}/settings`)
  return { ok: true }
}

export async function withdrawRequest(ws: string, requestId: string): Promise<R> {
  const p = z.object({ ws: uuid, r: uuid }).safeParse({ ws, r: requestId })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('withdraw_rights_request', { request: p.data.r })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}/settings`)
  return { ok: true }
}

export async function updateRequest(ws: string, requestId: string, status: string, outcome: string | null): Promise<R> {
  const p = z.object({
    ws: uuid, r: uuid, s: z.enum(['in_progress', 'completed', 'refused']),
    o: z.enum(['exported', 'corrected', 'restricted', 'not_applicable']).nullable(),
  }).safeParse({ ws, r: requestId, s: status, o: outcome })
  if (!p.success) return { ok: false, error: friendlyError('request_status_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('update_rights_request', { request: p.data.r, new_status: p.data.s, new_outcome: p.data.o })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  return { ok: true }
}

export async function eraseClient(ws: string, clientId: string, confirmName: string): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, n: z.string().max(80) }).safeParse({ ws, c: clientId, n: confirmName })
  if (!p.success) return { ok: false, error: friendlyError('confirm_mismatch') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('erase_client', { client: p.data.c, confirm_name: p.data.n })
  if (error) return { ok: false, error: friendlyError(error.message) }
  // Their reply videos' files go from Storage now, not just their details from the database.
  await drainVideoPurge(supabase, p.data.ws)
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  return { ok: true }
}
