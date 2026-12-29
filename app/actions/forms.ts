'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { env } from '@/lib/env'
import { uuid } from '@/lib/app/context'
import { formProblem, formSchema, type FormQuestionInput } from '@/lib/app/form-schema'
import { cleanName, fileType, INTAKE_BUCKET, INTAKE_MAX_BYTES } from '@/lib/app/intake-files'
import { signedUploadUrl } from '@/lib/app/video'

// Forms a coach makes and sends, and the documents on the intake. Every step is checked again in the database.
type Fail = { ok: false; error: string }
type R = { ok: true } | Fail
const fail = (e?: string): Fail => ({ ok: false, error: friendlyError(e) })

// Saves a form's draft (a new form when it has no id yet); publishing makes it the version that is sent from then on.
export async function saveCustomForm(ws: string, form: string | null, name: string, questions: FormQuestionInput[], publish: boolean):
  Promise<{ ok: true; form: string } | (Fail & { form?: string })> {
  const p = formSchema.safeParse({ ws, name, q: questions })
  if (!p.success) return fail(formProblem(p.error))
  if (form !== null && !uuid.safeParse(form).success) return fail('form_missing')
  const supabase = await userClient()
  const saved = await supabase.rpc('save_custom_form', { ws: p.data.ws, form, form_name: p.data.name, questions: p.data.q })
  if (saved.error) return fail(saved.error.message)
  const id = saved.data as string
  if (publish) {
    const { error } = await supabase.rpc('publish_custom_form', { ws: p.data.ws, form: id })
    if (error) return { ...fail(error.message), form: id }
  }
  revalidatePath(`/coach/${p.data.ws}/forms`)
  return { ok: true, form: id }
}

export async function discardCustomDraft(ws: string, form: string): Promise<{ ok: true; kept: boolean } | Fail> {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(form).success) return fail('form_missing')
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('discard_custom_draft', { ws, form })
  if (error) return fail(error.message)
  revalidatePath(`/coach/${ws}/forms`)
  return { ok: true, kept: data === true }
}

export async function removeCustomForm(ws: string, form: string): Promise<R> {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(form).success) return fail('form_missing')
  const supabase = await userClient()
  const { error } = await supabase.rpc('archive_custom_form', { ws, form })
  if (error) return fail(error.message)
  revalidatePath(`/coach/${ws}/forms`)
  return { ok: true }
}

export async function sendCustomForm(ws: string, form: string, clients: string[]): Promise<{ ok: true; sent: number } | Fail> {
  const p = z.object({ ws: uuid, form: uuid, clients: z.array(uuid).min(1).max(500) }).safeParse({ ws, form, clients })
  if (!p.success) return fail('form_clients_invalid')
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('send_custom_form', p.data)
  if (error) return fail(error.message)
  revalidatePath(`/coach/${ws}/forms`)
  return { ok: true, sent: Number(data) }
}

export async function withdrawForm(ws: string, request: string): Promise<R> {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(request).success) return fail('form_missing')
  const supabase = await userClient()
  const { error } = await supabase.rpc('withdraw_form', { request })
  if (error) return { ok: false, error: "That form has just been answered or taken back. Reload the page." }
  revalidatePath(`/coach/${ws}/forms`)
  return { ok: true }
}

// ---------- documents on the intake ----------
// The file goes from the browser straight to private Storage with a one-off link for this address only.
export async function startIntakeFile(ws: string, name: string, size: number): Promise<{ ok: true; id: string; uploadUrl: string; mime: string } | Fail> {
  const clean = cleanName(String(name)), mime = fileType(clean)
  if (!uuid.safeParse(ws).success || !mime || !Number.isInteger(size) || size < 1 || size > INTAKE_MAX_BYTES) return fail('file_invalid')
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('begin_intake_file', { ws, p_name: clean, p_mime: mime, p_size: size })
  if (error) return fail(error.message)
  const f = data as { id: string; path: string }
  const signed = await supabase.storage.from(INTAKE_BUCKET).createSignedUploadUrl(f.path)
  if (signed.error || !signed.data) return fail()
  const uploadUrl = /^https?:\/\//.test(signed.data.signedUrl) ? signed.data.signedUrl : signedUploadUrl(env().NEXT_PUBLIC_SUPABASE_URL, f.path, signed.data.token, INTAKE_BUCKET)
  return { ok: true, id: f.id, uploadUrl, mime }
}

export async function finishIntakeFile(ws: string, id: string): Promise<R> {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(id).success) return fail('file_missing')
  const supabase = await userClient()
  const { error } = await supabase.rpc('finish_intake_file', { file: id })
  if (error) return fail(error.message)
  revalidatePath(`/coach/${ws}/forms`)
  return { ok: true }
}

export async function removeIntakeFile(ws: string, id: string): Promise<R> {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(id).success) return fail('file_missing')
  const supabase = await userClient()
  const { data: f } = await supabase.from('intake_files').select('object_path').eq('workspace_id', ws).eq('id', id).maybeSingle()
  if (!f) return fail('file_missing')
  const gone = await supabase.storage.from(INTAKE_BUCKET).remove([f.object_path])
  if (gone.error) return fail('file_still_there')
  const { error } = await supabase.rpc('remove_intake_file', { file: id })
  if (error) return fail(error.message)
  revalidatePath(`/coach/${ws}/forms`)
  return { ok: true }
}
