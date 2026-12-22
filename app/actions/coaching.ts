'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError, COACH_PLAN_FULL } from '@/lib/validation'
import { sendEmailsSoon } from '@/lib/email/send-soon'
import { withUsual, MAX_SECONDS } from '@/lib/app/weekly'

// Coach actions. Each one is checked again in the database: owner of this workspace.
const uuid = z.uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
type R = { ok: true } | { ok: false; error: string }

const draftSchema = z.object({
  ws: uuid, c: uuid, rev: z.number().int().positive().nullable(),
  t: z.array(uuid).max(3),
  a: z.array(z.object({ template_id: uuid, due_on: isoDate })).max(5),
  steps: z.number().int().min(1000).max(40000).nullable(),
})
export type DraftInput = { templates: string[]; actions: { template_id: string; due_on: string }[]; steps: number | null }
type DraftR = { ok: true; revision: number } | { ok: false; error: string; conflict?: boolean }

// Saves the review draft. The database refuses a stale revision, so two tabs can't overwrite each other.
export async function saveReviewDraft(ws: string, checkinId: string, revision: number | null, d: DraftInput): Promise<DraftR> {
  const p = draftSchema.safeParse({ ws, c: checkinId, rev: revision, t: d.templates, a: d.actions, steps: d.steps })
  if (!p.success) return { ok: false, error: friendlyError('actions_invalid') }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_review_draft', {
    checkin: p.data.c, expected_revision: p.data.rev, templates: p.data.t, actions: p.data.a, steps_target: p.data.steps,
  })
  if (error) return { ok: false, error: friendlyError(error.message), conflict: error.message.includes('draft_conflict') }
  return { ok: true, revision: data as number }
}

// Sends the saved draft. The same send key twice sends once. withNote (AI assistance on) also sends the coach's
// personal note, through send_review_with_note; otherwise the original send_review runs unchanged. withVideo (a
// finished video is attached) sends through send_review_with_video, where the video alone is enough.
export async function sendReview(ws: string, checkinId: string, sendKey: string, revision: number, withNote = false, withVideo = false): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, k: uuid, rev: z.number().int().positive() }).safeParse({ ws, c: checkinId, k: sendKey, rev: revision })
  if (!p.success) return { ok: false, error: friendlyError('draft_conflict') }
  const supabase = await userClient()
  const { error } = withVideo
    ? await supabase.rpc('send_review_with_video', { checkin: p.data.c, send_key: p.data.k, expected_revision: p.data.rev, with_note: withNote })
    : await supabase.rpc(withNote ? 'send_review_with_note' : 'send_review', { checkin: p.data.c, send_key: p.data.k, expected_revision: p.data.rev })
  if (error) return { ok: false, error: friendlyError(error.message) }
  sendEmailsSoon()
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  return { ok: true }
}

// Saves the coach's personal note on the reply draft (AI assistance on). Same revision rule as the draft.
export async function saveReviewNote(ws: string, checkinId: string, revision: number | null, note: string): Promise<DraftR> {
  const p = z.object({ ws: uuid, c: uuid, rev: z.number().int().positive().nullable(), n: z.string().max(1200, 'Keep the note to 1,200 characters.') })
    .safeParse({ ws, c: checkinId, rev: revision, n: note })
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? friendlyError(undefined) }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('save_review_note', { checkin: p.data.c, expected_revision: p.data.rev, p_note: p.data.n })
  if (error) return { ok: false, error: friendlyError(error.message), conflict: error.message.includes('draft_conflict') }
  return { ok: true, revision: data as number }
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

// `time` is the usual session time. A programme with a week-by-week schedule uses it to plan the client's calendar.
export async function assignProgramme(ws: string, clientId: string, versionId: string, starts: string, time = '07:00'): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, v: uuid, s: isoDate, t: hhmm }).safeParse({ ws, c: clientId, v: versionId, s: starts, t: time })
  if (!p.success) return { ok: false, error: 'Choose a programme and a start date.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('assign_programme_from', { client: p.data.c, version: p.data.v, starts: p.data.s, at_time: p.data.t })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`); revalidatePath(`/coach/${p.data.ws}/programmes`, 'layout')
  return { ok: true }
}

export async function setArchived(ws: string, clientId: string, archived: boolean): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, a: z.boolean() }).safeParse({ ws, c: clientId, a: archived })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { error } = await supabase.rpc('set_client_archived', { client: p.data.c, archived: p.data.a })
  if (error) return { ok: false, error: error.message.includes('plan_capacity') ? COACH_PLAN_FULL : friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  return { ok: true }
}

const exerciseSchema = z.object({
  exercise_id: uuid, sets: z.number().int().min(1).max(10), rep_low: z.number().int().min(1).max(MAX_SECONDS),
  rep_high: z.number().int().min(1).max(MAX_SECONDS), start_kg: z.number().min(0).max(1000).nullable(),
  load_unit: z.enum(['kg', 'lb']).default('kg'),
  effort_kind: z.enum(['rpe', 'rir']).nullable().default(null),
  effort: z.number().min(0, 'Effort must be from 0 to 10.').max(10, 'Effort must be from 0 to 10.').multipleOf(0.5, 'Effort goes up in halves, such as 7.5.').nullable().default(null),
  rest_seconds: z.number().int().min(0).max(900).nullable().default(null),
  tempo: z.string().trim().toUpperCase().regex(/^[0-9X]-[0-9X]-[0-9X]-[0-9X]$/, 'Write tempo as four parts, such as 3-1-X-0.').nullable().default(null),
  alternatives: z.array(uuid).max(2, 'Choose up to two alternatives.').default([]),
  note: z.string().trim().max(200, 'Keep each note to 200 characters.').nullable().default(null),
  unit: z.enum(['reps', 'seconds']).default('reps'), per_side: z.boolean().default(false),
  mode: z.enum(['strength', 'control', 'hold', 'cardio', 'mobility']).default('strength'),
  rx: z.array(z.object({
    sets: z.number().int().min(1).max(10), low: z.number().int().min(1).max(MAX_SECONDS), high: z.number().int().min(1).max(MAX_SECONDS),
    rest: z.number().int().min(0).max(900).nullable(), effort: z.number().min(0, 'Effort must be from 0 to 10.').max(10, 'Effort must be from 0 to 10.').multipleOf(0.5, 'Effort goes up in halves, such as 7.5.').nullable(),
  }).refine((r) => r.low <= r.high, { message: 'Lowest reps must not be above highest reps.' })).min(1).max(52).nullable().default(null),
}).refine((e) => e.rep_low <= e.rep_high, { message: 'Lowest reps must not be above highest reps.' })
  .refine((e) => e.unit === 'seconds' || Math.max(e.rep_high, ...(e.rx ?? []).map((r) => r.high)) <= 100, { message: 'Reps go up to 100. For anything longer, set it in seconds.' })
  .refine((e) => (e.effort_kind === null) === (e.effort === null), { message: 'Give an effort number with RPE or reps in reserve, or choose no effort target.' })
  .refine((e) => !e.alternatives.includes(e.exercise_id) && new Set(e.alternatives).size === e.alternatives.length, { message: 'An alternative must be a different exercise.' })
const sessionSchema = z.object({ name: z.string().trim().min(1, 'Name every session.').max(40), exercises: z.array(exerciseSchema).min(1, 'Each session needs an exercise.').max(12) })

const planSchema = z.object({
  weeks: z.array(z.object({
    phase: z.enum(['learn', 'build', 'reset', 'review']),
    days: z.array(z.object({ day: z.number().int().min(1).max(7), session: z.number().int().min(1).max(7), rx: z.number().int().min(1).max(52) }))
      .min(1, 'Give every week at least one session, or remove the week.').max(7),
  })).min(1).max(52).nullable(),
  progression: z.string().trim().max(1000, 'Keep the progression rule to 1,000 characters.').nullable(),
  template_key: z.string().max(80).nullable(), template_version: z.number().int().min(1).nullable(),
})

export async function saveProgramme(ws: string, programmeId: string | null, name: string, sessions: unknown, publish: boolean, plan: unknown = null):
  Promise<{ ok: true; programmeId: string } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, id: uuid.nullable(), name: z.string().trim().min(1, 'Give the programme a name.').max(80), sessions: z.array(sessionSchema).min(1).max(7), publish: z.boolean(), plan: planSchema.nullable() })
    .safeParse({ ws, id: programmeId, name, sessions, publish, plan })
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? friendlyError(undefined) }
  const supabase = await userClient()
  const pl = p.data.plan
  const { data, error } = await supabase.rpc('save_programme', { ws: p.data.ws, programme: p.data.id, name: p.data.name, sessions: withUsual(p.data.sessions, pl?.weeks ?? null), publish: p.data.publish,
    // Saved from the builder, so a copy of a template is the coach's own version from here on.
    plan: pl ? { ...pl, customised: pl.template_key !== null } : null })
  if (error) return { ok: false, error: friendlyError(error.message) }
  const { data: v } = await supabase.from('programme_versions').select('programme_id').eq('id', data as string).single()
  revalidatePath(`/coach/${p.data.ws}/programmes`, 'layout')
  return { ok: true, programmeId: v!.programme_id }
}

// Copies the newest version of a programme into a new draft programme, then opens it.
export async function duplicateProgramme(ws: string, programmeId: string): Promise<{ ok: true; programmeId: string } | { ok: false; error: string }> {
  const p = z.object({ ws: uuid, id: uuid }).safeParse({ ws, id: programmeId })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('duplicate_programme', { ws: p.data.ws, programme: p.data.id })
  if (error) return { ok: false, error: /\bnot_found\b/.test(error.message) ? "That programme isn't available any more." : friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/programmes`, 'layout')
  return { ok: true, programmeId: data as string }
}

export async function decideSkip(ws: string, requestId: string, approve: boolean): Promise<R> {
  const p = z.object({ ws: uuid, r: uuid, a: z.boolean() }).safeParse({ ws, r: requestId, a: approve })
  if (!p.success) return { ok: false, error: friendlyError('request_closed') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('decide_checkin_skip', { request: p.data.r, approve: p.data.a })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}`, 'layout')
  return { ok: true }
}

const formQuestion = z.object({
  key: z.string().regex(/^[a-z_]{2,32}$/).optional(),
  prompt: z.string().trim().min(1).max(140),
  kind: z.enum(['choice', 'multi', 'yesno', 'scale5', 'scale10', 'number']),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(60)).max(8).optional(),
  min: z.number().finite().optional(), max: z.number().finite().optional(), unit: z.string().trim().max(12).optional(),
})
export type FormQuestionInput = z.infer<typeof formQuestion>

// Saves the check-in form draft; publishing makes it the form clients fill in from then on.
export async function saveCheckinForm(ws: string, name: string, questions: FormQuestionInput[], publish: boolean, purpose: 'checkin' | 'intake' = 'checkin'): Promise<R> {
  if (purpose !== 'checkin' && purpose !== 'intake') return { ok: false, error: friendlyError('form_questions_invalid') }
  const p = z.object({ ws: uuid, name: z.string().trim().min(1).max(60), q: z.array(formQuestion).min(1).max(15) }).safeParse({ ws, name, q: questions })
  if (!p.success) {
    const path = p.error.issues[0]?.path ?? []
    return { ok: false, error: friendlyError(path[0] === 'name' ? 'form_name_invalid' : path.includes('options') ? 'form_options_invalid' : 'form_questions_invalid') }
  }
  const supabase = await userClient()
  const saved = await supabase.rpc('save_form', { ws: p.data.ws, purpose, form_name: p.data.name, questions: p.data.q })
  if (saved.error) return { ok: false, error: friendlyError(saved.error.message) }
  if (publish) {
    const { error } = await supabase.rpc('publish_form', { ws: p.data.ws, purpose })
    if (error) return { ok: false, error: friendlyError(error.message) }
  }
  revalidatePath(`/coach/${p.data.ws}/forms`)
  return { ok: true }
}

export async function discardCheckinFormDraft(ws: string, purpose: 'checkin' | 'intake' = 'checkin'): Promise<R> {
  if (!uuid.safeParse(ws).success || (purpose !== 'checkin' && purpose !== 'intake')) return { ok: false, error: friendlyError('forbidden') }
  const supabase = await userClient()
  const { error } = await supabase.rpc('discard_form_draft', { ws, purpose })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}/forms`)
  return { ok: true }
}

// CM09 phases. Planned rate is percent of body weight per week; starting weight is in kilograms.
export async function startPhase(ws: string, clientId: string, input: { name: string; goal: string; starts: string; rate: number | null; baselineKg: number | null }): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, name: z.string().trim().min(1).max(60), goal: z.enum(['lose', 'gain', 'maintain']), starts: isoDate,
    rate: z.number().positive().max(2).nullable(), base: z.number().min(30).max(300).nullable() })
    .safeParse({ ws, c: clientId, name: input.name, goal: input.goal, starts: input.starts, rate: input.rate, base: input.baselineKg })
  if (!p.success) return { ok: false, error: 'Check the phase name, goal, start date, rate (0–2%) and starting weight.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('start_client_phase', { client: p.data.c, name: p.data.name, goal: p.data.goal, starts: p.data.starts,
    planned_rate: p.data.goal === 'maintain' ? null : p.data.rate, baseline: p.data.base })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`)
  return { ok: true }
}

export async function endPhase(ws: string, clientId: string, onDate: string): Promise<R> {
  const p = z.object({ ws: uuid, c: uuid, d: isoDate }).safeParse({ ws, c: clientId, d: onDate })
  if (!p.success) return { ok: false, error: 'Choose a date.' }
  const supabase = await userClient()
  const { error } = await supabase.rpc('end_client_phase', { client: p.data.c, on_date: p.data.d })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${p.data.ws}/clients/${p.data.c}`)
  return { ok: true }
}
