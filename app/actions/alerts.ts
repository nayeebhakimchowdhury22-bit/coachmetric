'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { alertLink, KINDS } from '@/lib/app/alerts'

// CM18. Row-level security limits every read to the caller's own alerts; the database checks the rest.
const uuid = z.uuid()

const paths = (ws: string) => { revalidatePath(`/coach/${ws}`, 'layout'); revalidatePath(`/c/${ws}`, 'layout') }

// Opening marks the alert read and goes to the record. The link comes from the stored row, not the form.
export async function openAlert(ws: string, alertId: string) {
  const p = z.object({ ws: uuid, id: uuid }).safeParse({ ws, id: alertId })
  if (!p.success) redirect('/home')
  const supabase = await userClient()
  const { data: a } = await supabase.from('notifications').select('kind, client_id, subject_id').eq('workspace_id', p.data.ws).eq('id', p.data.id).maybeSingle()
  if (!a) redirect(`/home`)
  await supabase.rpc('mark_alerts_read', { ws: p.data.ws, ids: [p.data.id] })
  paths(p.data.ws)
  redirect(alertLink(p.data.ws, a))
}

export async function markAllAlertsRead(ws: string) {
  if (!uuid.safeParse(ws).success) return
  const supabase = await userClient()
  await supabase.rpc('mark_alerts_read', { ws, ids: null })
  paths(ws)
}

export async function setAlertMute(ws: string, kind: string, muted: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, kind: z.enum(Object.keys(KINDS) as [string, ...string[]]), muted: z.boolean() }).safeParse({ ws, kind, muted })
  if (!p.success) return { ok: false, error: friendlyError('alert_kind_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_alert_mute', { ws: p.data.ws, p_kind: p.data.kind, muted: p.data.muted })
  if (error) return { ok: false, error: friendlyError(error.message) }
  return { ok: true }
}
