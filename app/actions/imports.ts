'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { parseClientList, MAX_BYTES } from '@/lib/import/csv'
import { FILE_ERROR } from '@/lib/app/import-labels'

// Client list import (P08). The database checks owner, MFA, the import switch and every row.
type R = { ok: true } | { ok: false; error: string }
const uuid = z.uuid()

export async function stageImport(ws: string, form: FormData): Promise<{ ok: true; job: string } | { ok: false; error: string }> {
  if (!uuid.safeParse(ws).success) return { ok: false, error: friendlyError(undefined) }
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Choose a CSV file first.' }
  if (file.size > MAX_BYTES) return { ok: false, error: FILE_ERROR.too_large }
  const parsed = parseClientList(new Uint8Array(await file.arrayBuffer()))
  if (!parsed.ok) return { ok: false, error: FILE_ERROR[parsed.error] }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('import_stage', { ws, rows: parsed.rows, file_bytes: parsed.bytes })
  if (error || !data) return { ok: false, error: friendlyError(error?.message) }
  return { ok: true, job: data as string }
}

export async function commitImport(ws: string, job: string, expected: number): Promise<R> {
  const p = z.object({ ws: uuid, j: uuid, n: z.number().int().min(1).max(200) }).safeParse({ ws, j: job, n: expected })
  if (!p.success) return { ok: false, error: friendlyError('import_count_mismatch') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('import_commit', { job: p.data.j, expected: p.data.n })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  return { ok: true }
}

async function simple(ws: string, id: string, fn: 'import_cancel' | 'import_undo' | 'remove_planned_client', arg: string): Promise<R> {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(id).success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc(fn, { [arg]: id })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}`, 'layout')
  return { ok: true }
}
export const cancelImport = async (ws: string, job: string) => simple(ws, job, 'import_cancel', 'job')
export const undoImport = async (ws: string, job: string) => simple(ws, job, 'import_undo', 'job')
export const removePlanned = async (ws: string, id: string) => simple(ws, id, 'remove_planned_client', 'planned')
