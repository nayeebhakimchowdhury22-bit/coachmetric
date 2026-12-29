'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { answersSchema } from '@/lib/app/form-schema'
import { INTAKE_BUCKET } from '@/lib/app/intake-files'
import { friendlyError, NOTICE_VERSION } from '@/lib/validation'
import { fromKg, type Units } from '@/lib/domain/units'

// Every action acts as the signed-in person. The database works out which client record is
// theirs; nothing here passes a client id, role or email from the browser.

const uuid = z.uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const metricKey = z.enum(['weight', 'steps', 'sleep_hours', 'energy', 'hunger'])

type SaveResult =
  | { ok: true; outcome: 'saved' | 'unchanged' | 'cleared'; version: number | null }
  | { ok: false; error: string; latest?: { value: number | null; version: number | null } }

export async function saveMetric(ws: string, metric: string, date: string, input: number | null, expectedVersion: number | null): Promise<SaveResult> {
  const p = z.object({ ws: uuid, metric: metricKey, date: isoDate, input: z.number().finite().nullable(), v: z.number().int().positive().nullable() })
    .safeParse({ ws, metric, date, input, v: expectedVersion })
  if (!p.success) return { ok: false, error: 'Enter a number.' }
  const supabase = await userClient()
  let call
  let units: Units = 'metric'
  if (p.data.metric === 'weight') {
    // Weight keeps what the person typed and its unit. The database converts pounds to kilograms.
    const { data: w } = await supabase.from('workspaces').select('units').eq('id', p.data.ws).maybeSingle()
    units = (w?.units as Units) ?? 'metric'
    const unit = units === 'imperial' ? 'lb' : 'kg'
    call = supabase.rpc('save_weight', {
      ws: p.data.ws, on_date: p.data.date, raw_value: p.data.input, raw_unit: p.data.input === null ? null : unit, expected_version: p.data.v,
    })
  } else {
    call = supabase.rpc('save_metric', {
      ws: p.data.ws, metric: p.data.metric, on_date: p.data.date, value: p.data.input, expected_version: p.data.v,
    })
  }
  const { data, error } = await call
  if (error) {
    const res: SaveResult = { ok: false, error: friendlyError(error.message) }
    if (error.message.includes('conflict')) {
      const { data: cur } = await supabase.from('metric_observations').select('value, version')
        .eq('workspace_id', p.data.ws).eq('metric_key', p.data.metric).eq('local_date', p.data.date).maybeSingle()
      // Weight is stored in kilograms; the form shows the person's own unit.
      const v = cur ? Number(cur.value) : null
      res.latest = { value: v !== null && p.data.metric === 'weight' ? fromKg(v, units) : v, version: cur?.version ?? null }
    }
    return res
  }
  // No page-wide refresh here: the form already shows the saved value, and re-rendering the whole of Today
  // on every tap made the daily check-in feel slow. The form asks for a quiet refresh once the taps stop.
  const row = (data as { outcome: 'saved' | 'unchanged' | 'cleared'; version: number | null }[])[0]
  return { ok: true, outcome: row.outcome, version: row.version }
}

export async function setMetricEnabled(ws: string, metric: string, on: boolean): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ ws: uuid, metric: metricKey, on: z.boolean() }).safeParse({ ws, metric, on })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_metric_enabled', { ws: p.data.ws, metric: p.data.metric, on_off: p.data.on, notice_version: NOTICE_VERSION })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}

export async function submitCheckin(ws: string, week: string, answers: Record<string, string | string[] | number>): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ ws: uuid, week: isoDate, answers: answersSchema })
    .safeParse({ ws, week, answers })
  if (!p.success) return { ok: false, error: friendlyError('answers_incomplete') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('submit_weekly_checkin', { ws: p.data.ws, week: p.data.week, answers: p.data.answers })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}

export async function acknowledgeFeedback(ws: string, checkinId: string) {
  if (!uuid.safeParse(ws).success || !uuid.safeParse(checkinId).success) return
  const supabase = await userClient()
  await supabase.from('checkin_reviews').update({ acknowledged_at: new Date().toISOString() }).eq('checkin_id', checkinId).is('acknowledged_at', null)
  revalidatePath(`/c/${ws}`, 'layout')
}

const setSchema = z.object({
  exercise_id: uuid,
  set_number: z.number().int().min(1).max(20),
  kg: z.number().min(0).max(1000),
  reps: z.number().int().min(0).max(200),
  // A timed set (a hold, a stretch, cardio): its seconds, with reps left at 0.
  seconds: z.number().int().min(1).max(7200).optional(),
  warmup: z.boolean().optional(),
  // Set when the client swapped the prescribed exercise for one of the coach's alternatives.
  substitute_for: z.uuid().optional(),
})

// request_id is created once on the phone and reused for every retry, so a workout
// sent twice (for example after losing signal) is stored once.
export async function logWorkout(ws: string, requestId: string, sessionId: string, date: string, sets: unknown, startedAt: string | null = null):
  Promise<{ ok: true; id: string } | { ok: false; error: string; retry?: boolean }> {
  const p = z.object({ ws: uuid, requestId: uuid, sessionId: uuid, date: isoDate, sets: z.array(setSchema).min(1).max(100).refine((a) => new Set(a.map((x) => `${x.exercise_id}|${x.set_number}`)).size === a.length), started: z.iso.datetime().nullable() })
    .safeParse({ ws, requestId, sessionId, date, sets, started: startedAt })
  if (!p.success) return { ok: false, error: friendlyError('sets_invalid') }
  const supabase = await userClient()
  // The database keeps the start time only if it is within 6 hours before saving.
  const { data, error } = await supabase.rpc('log_workout_timed', {
    ws: p.data.ws, request_id: p.data.requestId, session: p.data.sessionId, on_date: p.data.date, sets: p.data.sets, started: p.data.started,
  })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true, id: data as string }
}

export async function setActionDone(ws: string, actionId: string, done: boolean): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ ws: z.uuid(), a: z.uuid(), d: z.boolean() }).safeParse({ ws, a: actionId, d: done })
  if (!p.success) return { ok: false, error: friendlyError('forbidden') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_action_done', { action: p.data.a, done: p.data.d })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}

export async function requestSkip(ws: string, week: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ ws: z.uuid(), w: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), r: z.enum(['travel', 'illness', 'holiday', 'busy', 'other']) })
    .safeParse({ ws, w: week, r: reason })
  if (!p.success) return { ok: false, error: friendlyError('skip_reason_invalid') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('request_checkin_skip', { ws: p.data.ws, week: p.data.w, reason: p.data.r })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}

export async function withdrawSkip(ws: string, requestId: string): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ ws: z.uuid(), r: z.uuid() }).safeParse({ ws, r: requestId })
  if (!p.success) return { ok: false, error: friendlyError('forbidden') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('withdraw_checkin_skip', { request: p.data.r })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}

export async function submitIntake(ws: string, answers: Record<string, string | string[] | number>): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ ws: uuid, answers: answersSchema }).safeParse({ ws, answers })
  if (!p.success) return { ok: false, error: friendlyError('answers_incomplete') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('submit_intake', { ws: p.data.ws, answers: p.data.answers })
  if (error) return { ok: false, error: friendlyError(error.message) }
  await linkIntakeFiles(supabase, p.data.ws)
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}

// The documents the client was just given go out by email. The email job has no access to the files, so the client's
// own session makes a link to each that lasts a week. If this fails the email still goes, with a link to the page.
async function linkIntakeFiles(supabase: Awaited<ReturnType<typeof userClient>>, ws: string) {
  try {
    const { data: files } = await supabase.from('intake_files').select('id, object_path').eq('workspace_id', ws).eq('status', 'ready').limit(10)
    if (!files?.length) return
    const links = await Promise.all(files.map(async (f) => {
      const { data } = await supabase.storage.from(INTAKE_BUCKET).createSignedUrl(f.object_path, 7 * 86400)
      return [f.id, data ? new URL(data.signedUrl, 'http://x').searchParams.get('token') : null] as const
    }))
    await supabase.rpc('save_intake_links', { ws, links: Object.fromEntries(links.filter(([, t]) => t)) })
  } catch { console.error('intake document links not made') }
}

// A form the coach made and sent to this client.
export async function submitCustomForm(ws: string, request: string, answers: Record<string, string | string[] | number>): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ ws: uuid, request: uuid, answers: answersSchema }).safeParse({ ws, request, answers })
  if (!p.success) return { ok: false, error: friendlyError('answers_incomplete') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('submit_custom_form', p.data)
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/c/${p.data.ws}`, 'layout')
  return { ok: true }
}
