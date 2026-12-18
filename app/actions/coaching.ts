'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'

// Coach actions. Each one is checked again in the database: owner of this workspace, with MFA.
const uuid = z.uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
type R = { ok: true } | { ok: false; error: string }

export async function sendFeedback(ws: string, checkinId: string, templateIds: string[]): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, t: z.array(uuid).min(1).max(3) }).safeParse({ ws, c: checkinId, t: templateIds })
  if (!p.success) return { ok: false, error: friendlyError('templates_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('submit_review', { checkin: p.data.c, templates: p.data.t })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  return { ok: true }
}

export async function setTarget(ws: string, clientId: string, metric: string, target: number | null, starts: string): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, m: z.enum(['steps', 'sleep_hours']), t: z.number().positive().nullable(), s: isoDate })
    .safeParse({ ws, c: clientId, m: metric, t: target, s: starts })
  if (!p.success) return { ok: false, error: 'Enter a number above zero, or leave it empty to remove the target.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_target', { client: p.data.c, metric: p.data.m, target: p.data.t, starts: p.data.s })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`)
  return { ok: true }
}

export async function assignProgramme(ws: string, clientId: string, versionId: string, starts: string): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, v: uuid, s: isoDate }).safeParse({ ws, c: clientId, v: versionId, s: starts })
  if (!p.success) return { ok: false, error: 'Choose a programme and a start date.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('assign_programme', { client: p.data.c, version: p.data.v, starts: p.data.s })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`)
  return { ok: true }
}

export async function setArchived(ws: string, clientId: string, archived: boolean): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, a: z.boolean() }).safeParse({ ws, c: clientId, a: archived })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_client_archived', { client: p.data.c, archived: p.data.a })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  return { ok: true }
}

const exerciseSchema = z.object({
  exercise_id: uuid, sets: z.number().int().min(1).max(10), rep_low: z.number().int().min(1).max(100),
  rep_high: z.number().int().min(1).max(100), start_kg: z.number().min(0).max(1000).nullable(),
}).refine((e) => e.rep_low <= e.rep_high, { message: 'Lowest reps must not be above highest reps.' })
const sessionSchema = z.object({ name: z.string().trim().min(1, 'Name every session.').max(40), exercises: z.array(exerciseSchema).min(1, 'Each session needs an exercise.').max(12) })

export async function saveProgramme(ws: string, programmeId: string | null, name: string, sessions: unknown, publish: boolean):
  Promise<{ ok: true; programmeId: string } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, id: uuid.nullable(), name: z.string().trim().min(1, 'Give the programme a name.').max(80), sessions: z.array(sessionSchema).min(1).max(7), publish: z.boolean() })
    .safeParse({ ws, id: programmeId, name, sessions, publish })
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? friendlyError(undefined) }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_programme', { ws: p.data.ws, programme: p.data.id, name: p.data.name, sessions: p.data.sessions, publish: p.data.publish })
  if (error) return { ok: false, error: friendlyError(error.message) }
  const { data: v } = await supabase.from('programme_versions').select('programme_id').eq('id', data as string).single()
  revalidatePath(`/coach/${p.data.ws}/programmes`, 'layout')
  return { ok: true, programmeId: v!.programme_id }
}
