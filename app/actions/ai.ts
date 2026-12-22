'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/validation'
import { weekStart, addDays } from '@/lib/domain/dates'
import { aiOn, loadBundle, bundleRange, buildSummary, storeSummary, syncSignals, buildDraft, type SummaryView, type DraftView } from '@/lib/ai/server'
import { endOf } from '@/lib/app/weekly'
import { lastClosedWeek, weekSoFar, programmeReview, type Suggestion, type Style } from '@/lib/ai/compose'
import { hrefsFor, plateaus, type PlateauResult } from '@/lib/ai/rules'
import { parseQuestion, QUERY, CATALOGUE, CLIENT_QUERIES, runTrainingBelow, runAwaitingFeedback, runProgrammesEnding, runWeeklyCompare, runExerciseProgress, runClientAdherence, type Answer, type Roster, type Query } from '@/lib/ai/ask'
import { parseBundle } from '@/lib/ai/bundle'
import { makeProvider, parseJsonObject, GUARD } from '@/lib/ai/provider'
import { env } from '@/lib/env'

// Coach actions for AI-assisted coaching. Each one checks, on the server: a valid id, the workspace switch is on,
// and (in the database) that the caller owns the workspace with a second factor. Nothing here sends anything to a
// client, changes a programme or sets a target.
const uuid = z.uuid()
const OFF = 'AI assistance is switched off for this workspace.'
type Fail = { ok: false; error: string }

async function ctx(ws: string) {
  if (!uuid.safeParse(ws).success) return null
  const supabase = await userClient()
  const s = await aiOn(supabase, ws)
  return s ? { supabase, s } : null
}
const log = (supabase: Awaited<ReturnType<typeof userClient>>, ws: string, kind: string, client: string | null, source: string | null = null, model: string | null = null, rv: number | null = null) =>
  supabase.rpc('log_ai_event', { ws, p_kind: kind, client, p_source: source, p_model: model, p_rule_version: rv }).then(() => null, () => null)

// ---------- A. weekly summary ----------
export type SummaryResult = { ok: true; summary: SummaryView; stored: { revision: number; generated_at: string } | null; stale: boolean; clientId: string } | Fail
export async function getSummary(ws: string, clientId: string, period: string, refresh: boolean): Promise<SummaryResult> {
  const c = await ctx(ws)
  if (!c) return { ok: false, error: OFF }
  if (!uuid.safeParse(clientId).success || !/^(last|sofar|\d{4}-\d{2}-\d{2})$/.test(period)) return { ok: false, error: friendlyError(undefined) }
  try {
    const { data: t } = await c.supabase.rpc('ai_client_bundle', { client: clientId, from_d: '2000-01-01', to_d: '2000-01-01' })
    const today = String((t as { today: string }).today)
    const p = period === 'sofar' ? weekSoFar(today) : period === 'last' ? lastClosedWeek(today) : { start: weekStart(period), end: addDays(weekStart(period), 6), soFar: false }
    if (!p) return { ok: false, error: 'The week has only just started, so there is nothing to summarise yet.' }
    if (!p.soFar && p.end >= today) return { ok: false, error: 'That week has not finished yet. Choose “Week so far”.' }
    const b = await loadBundle(c.supabase, clientId, addDays(p.start, -112), p.soFar ? today : p.end)
    b.today = today
    const { data: prior } = await c.supabase.from('ai_summaries').select('body, facts, coverage, source, model, revision, generated_at, input_hash, rule_version').eq('workspace_id', ws).eq('client_id', clientId).eq('period_start', p.start).maybeSingle()
    const fresh = await buildSummary(null, ws, b, p, c.s, async () => false) // rules-only pass, to learn the current hash
    if (prior && !refresh && !p.soFar) {
      const stale = prior.input_hash !== fresh.hash || prior.rule_version !== c.s.rule_version
      return { ok: true, clientId, stale, stored: { revision: prior.revision, generated_at: prior.generated_at },
        summary: { ...fresh, body: prior.body, source: prior.source, model: prior.model, coverage: prior.coverage ?? fresh.coverage } }
    }
    const v = await buildSummary(c.supabase, ws, b, p, c.s)
    if (p.soFar) { await log(c.supabase, ws, 'summary_generated', clientId, v.source, v.model, c.s.rule_version); return { ok: true, clientId, summary: v, stored: null, stale: false } }
    const rev = await storeSummary(c.supabase, ws, clientId, v, c.s.rule_version)
    revalidatePath(`/coach/${ws}/clients/${clientId}`)
    return { ok: true, clientId, summary: v, stored: { revision: rev, generated_at: new Date().toISOString() }, stale: false }
  } catch (e) {
    return { ok: false, error: (e as Error).message === 'forbidden' ? 'That client is not available.' : 'We couldn’t build the summary. Your records are unchanged; try again.' }
  }
}

// ---------- B, D, F. signals ----------
export async function checkClient(ws: string, clientId: string): Promise<{ ok: true; count: number } | Fail> {
  const c = await ctx(ws)
  if (!c || !uuid.safeParse(clientId).success) return { ok: false, error: OFF }
  try {
    const { data: t } = await c.supabase.rpc('ai_client_bundle', { client: clientId, from_d: '2000-01-01', to_d: '2000-01-01' })
    const r = bundleRange(String((t as { today: string }).today))
    const b = await loadBundle(c.supabase, clientId, r.from, r.to)
    const sig = await syncSignals(c.supabase, ws, b, c.s)
    await log(c.supabase, ws, 'signals_checked', clientId, 'rules', null, c.s.rule_version)
    revalidatePath(`/coach/${ws}`, 'layout')
    return { ok: true, count: sig.length }
  } catch { return { ok: false, error: 'We couldn’t check this client. Try again.' } }
}

// Checks every active client the coach can see, a few at a time.
export async function checkRoster(ws: string): Promise<{ ok: true; clients: number; signals: number } | Fail> {
  const c = await ctx(ws)
  if (!c) return { ok: false, error: OFF }
  const { data: list, error } = await c.supabase.from('client_profiles').select('id').eq('workspace_id', ws).is('archived_at', null).limit(500)
  if (error) return { ok: false, error: friendlyError(undefined) }
  const { data: t } = list?.length ? await c.supabase.rpc('ai_client_bundle', { client: list[0]!.id, from_d: '2000-01-01', to_d: '2000-01-01' }) : { data: null }
  if (!t) return { ok: true, clients: 0, signals: 0 }
  const r = bundleRange(String((t as { today: string }).today))
  let n = 0
  const ids = (list ?? []).map((x) => x.id as string)
  for (let i = 0; i < ids.length; i += 5) {
    const got = await Promise.all(ids.slice(i, i + 5).map(async (id) => {
      try { return (await syncSignals(c.supabase, ws, await loadBundle(c.supabase, id, r.from, r.to), c.s)).length } catch { return 0 }
    }))
    n += got.reduce((a, b) => a + b, 0)
  }
  await log(c.supabase, ws, 'signals_checked', null, 'rules', null, c.s.rule_version)
  revalidatePath(`/coach/${ws}`, 'layout')
  return { ok: true, clients: ids.length, signals: n }
}

export async function actOnSignal(ws: string, signalId: string, action: 'snooze' | 'dismiss' | 'reviewed' | 'reopen', until: string | null = null): Promise<{ ok: true } | Fail> {
  const c = await ctx(ws)
  if (!c) return { ok: false, error: OFF }
  const p = z.object({ s: uuid, a: z.enum(['snooze', 'dismiss', 'reviewed', 'reopen']), u: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }).safeParse({ s: signalId, a: action, u: until })
  if (!p.success) return { ok: false, error: friendlyError(undefined) }
  const { error } = await c.supabase.rpc('act_ai_signal', { signal: p.data.s, action: p.data.a, until: p.data.u })
  if (error) return { ok: false, error: error.message.includes('snooze_invalid') ? 'Choose a date within the next 60 days.' : friendlyError(error.message) }
  revalidatePath(`/coach/${ws}`, 'layout')
  return { ok: true }
}

// ---------- C. reply draft ----------
export type DraftResult = { ok: true; draft: DraftView; checkinId: string } | Fail
export async function draftCheckinReply(ws: string, checkinId: string): Promise<DraftResult> {
  const c = await ctx(ws)
  if (!c || !uuid.safeParse(checkinId).success) return { ok: false, error: OFF }
  const { data: ck } = await c.supabase.from('weekly_checkins').select('id, client_id, week_start, client_profiles(display_name)').eq('workspace_id', ws).eq('id', checkinId).maybeSingle()
  if (!ck) return { ok: false, error: 'That check-in is not available.' }
  try {
    const { data: t } = await c.supabase.rpc('ai_client_bundle', { client: ck.client_id, from_d: '2000-01-01', to_d: '2000-01-01' })
    const today = String((t as { today: string }).today)
    const b = await loadBundle(c.supabase, ck.client_id as string, addDays(ck.week_start as string, -56), today)
    const name = (ck.client_profiles as unknown as { display_name: string } | null)?.display_name ?? ''
    const first = name.split(/\s+/)[0]?.replace(/[^\p{L}'-]/gu, '').slice(0, 30) || 'there'
    const d = await buildDraft(c.supabase, ws, b, checkinId, first, c.s.reply_style)
    if (!d) return { ok: false, error: 'That check-in is not available.' }
    await log(c.supabase, ws, 'draft_generated', ck.client_id as string, d.source, d.model, c.s.rule_version)
    return { ok: true, draft: d, checkinId }
  } catch { return { ok: false, error: 'We couldn’t draft a reply. You can still write and send your own.' } }
}

export async function noteDraftUse(ws: string, clientId: string, kind: 'draft_inserted' | 'draft_discarded') {
  const c = await ctx(ws)
  if (!c || !uuid.safeParse(clientId).success) return
  await log(c.supabase, ws, kind, clientId)
}

// ---------- E. programme review and D. plateau, read-only ----------
export type TrainingInsight = { ok: true; suggestions: Suggestion[]; plateaus: PlateauResult[] } | Fail
export async function trainingInsight(ws: string, clientId: string): Promise<TrainingInsight> {
  const c = await ctx(ws)
  if (!c || !uuid.safeParse(clientId).success) return { ok: false, error: OFF }
  try {
    const { data: t } = await c.supabase.rpc('ai_client_bundle', { client: clientId, from_d: '2000-01-01', to_d: '2000-01-01' })
    const r = bundleRange(String((t as { today: string }).today))
    const b = await loadBundle(c.supabase, clientId, r.from, r.to)
    const pl = plateaus(b, c.s)
    return { ok: true, plateaus: pl, suggestions: programmeReview(b, c.s, hrefsFor(ws, clientId), { plateaus: pl }) }
  } catch { return { ok: false, error: 'We couldn’t review the training data. Try again.' } }
}

// ---------- G. questions ----------
export type AskResult = { ok: true; answer: Answer; source: 'rules' | 'model'; scope: string; contextKey: string } | Fail
export async function ask(ws: string, scopeClient: string | null, question: string, contextKey: string): Promise<AskResult> {
  const c = await ctx(ws)
  if (!c) return { ok: false, error: OFF }
  const p = z.object({ c: uuid.nullable(), q: z.string().trim().min(3, 'Ask a question.').max(300, 'Keep the question under 300 characters.'), k: z.string().max(200) }).safeParse({ c: scopeClient, q: question, k: contextKey })
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? friendlyError(undefined) }
  // The authorised roster comes from the database, as the signed-in coach. Names never go to a provider.
  const { data: rf, error } = await c.supabase.rpc('ai_roster_facts', { ws, from_d: '2000-01-01', to_d: '2000-01-01' })
  if (error) return { ok: false, error: friendlyError(undefined) }
  const today = String((rf as { today: string }).today)
  const names = ((rf as { clients: { id: string; name: string; archived: boolean }[] }).clients ?? []).map((x) => ({ id: x.id, name: x.name, archived: x.archived }))
  if (p.data.c && !names.some((n) => n.id === p.data.c)) return { ok: false, error: 'That client is not available.' }
  const scope = p.data.c ? `about ${names.find((n) => n.id === p.data.c)!.name}` : `about all ${names.filter((n) => !n.archived).length} active clients you coach`
  let exercises: string[] = []
  if (p.data.c) {
    const { data: ex } = await c.supabase.rpc('ai_client_bundle', { client: p.data.c, from_d: addDays(today, -119), to_d: today })
    exercises = parseBundle(ex).exercises.map((e) => e.name)
  }
  let parsed = parseQuestion(p.data.q, { client: p.data.c, roster: names, exercises })
  let source: 'rules' | 'model' = 'rules'
  // With a provider, the model may pick a query from the same catalogue when the rules don't recognise the wording.
  if (!parsed.ok && parsed.kind === 'unsupported') {
    const e = env()
    const prov = e.AI_PROVIDER === 'anthropic' ? makeProvider({ provider: 'anthropic', apiKey: e.ANTHROPIC_API_KEY, model: e.AI_MODEL, timeoutMs: e.AI_TIMEOUT_MS, baseURL: e.AI_PROVIDER_BASE }) : null
    const capOk = prov ? (await c.supabase.rpc('ai_take_call', { ws, cap: e.AI_DAILY_CALL_CAP ?? 300 })).data === true : false
    if (prov && capOk) {
      // Pseudonymise: every authorised name in the question becomes a placeholder before it leaves the server.
      const map = names.map((n, i) => ({ ...n, ph: `C${i + 1}` }))
      let q = p.data.q
      for (const n of [...map].sort((a, b) => b.name.length - a.name.length)) q = q.replace(new RegExp(n.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), n.ph)
      for (const n of map) { const f = n.name.split(/\s+/)[0]!; if (f.length > 2 && map.filter((m) => m.name.split(/\s+/)[0] === f).length === 1) q = q.replace(new RegExp(`\\b${f}\\b`, 'gi'), n.ph) }
      const r = await prov.generate({ task: 'intent', maxTokens: 1000, input: { question: q, scope: p.data.c ? 'this_client' : 'roster', exercises },
        system: `${GUARD}\nChoose the one query that answers the coach's question. ${CATALOGUE}\nReturn {"query": ..., plus its parameters}.` })
      await c.supabase.rpc('ai_record_usage', { ws, input_tokens: r.ok ? r.inputTokens : 0, output_tokens: r.ok ? r.outputTokens : 0, failed: !r.ok }).then(() => null, () => null)
      const raw = r.ok ? parseJsonObject(r.text) : null
      if (raw) {
        const cl = raw.client === 'this_client' ? p.data.c : map.find((m) => m.ph === raw.client)?.id ?? null
        if (raw.query === 'clarify' && Array.isArray(raw.options)) parsed = { ok: false, kind: 'clarify', options: raw.options.map((o) => map.find((m) => m.ph === o)?.id).filter((x): x is string => !!x) }
        else {
          const v = QUERY.safeParse({ ...raw, ...(raw.client !== undefined ? { client: cl } : {}) })
          if (v.success && (!CLIENT_QUERIES.has(v.data.query) || ('client' in v.data && v.data.client))) { parsed = { ok: true, q: v.data }; source = 'model' }
        }
      }
    }
  }
  const out = (a: Answer): AskResult => ({ ok: true, answer: a, source, scope, contextKey: p.data.k })
  if (!parsed.ok) {
    if (parsed.kind === 'clarify') return out({ ok: false, kind: 'clarify', message: 'More than one client matches. Which one do you mean?', options: parsed.options.map((id) => ({ id, name: names.find((n) => n.id === id)?.name ?? '' })) })
    return out({ ok: false, kind: 'unsupported', message: parsed.missing })
  }
  const q: Query = parsed.q
  const H = (id: string) => hrefsFor(ws, id)
  let a: Answer
  if (q.query === 'training_below' || q.query === 'awaiting_feedback' || q.query === 'programmes_ending') {
    if (p.data.c) return out({ ok: false, kind: 'unsupported', message: 'That is a question about all your clients. Ask it from the Clients page.' })
    const days = q.query === 'training_below' ? q.days : 14
    const { data, error: e2 } = await c.supabase.rpc('ai_roster_facts', { ws, from_d: addDays(today, -days), to_d: addDays(today, -1) })
    if (e2) return { ok: false, error: friendlyError(undefined) }
    const roster = data as Roster
    if (q.query === 'programmes_ending') {
      // A scheduled programme ends with its last week, even though the client stays on it until the next one.
      const { data: sch } = await c.supabase.from('programme_assignments').select('client_id, starts_on, programme_versions!inner(weeks)').eq('workspace_id', ws).is('ends_on', null).lte('starts_on', today).not('programme_versions.weeks', 'is', null).limit(5000)
      const end = new Map((sch ?? []).map((x) => [x.client_id as string, endOf(x.starts_on, (x.programme_versions as unknown as { weeks: number }).weeks)]))
      for (const r of roster.clients) if (r.programme && !r.programme.to && end.has(r.id)) r.programme.to = end.get(r.id)!
    }
    a = q.query === 'training_below' ? runTrainingBelow(roster, q.percent, q.days, (id) => H(id).training)
      : q.query === 'awaiting_feedback' ? runAwaitingFeedback(roster, (id) => `/coach/${ws}/review/${id}`, `/coach/${ws}/clients?view=feedback`)
      : runProgrammesEnding(roster, q.days, (id) => `${H(id).training}#programme`)
  } else {
    // Client questions recheck access by loading that client's records as the coach.
    const cid = q.client
    if (p.data.c && cid !== p.data.c) return out({ ok: false, kind: 'unsupported', message: 'This box answers questions about the client you have open.' })
    if (!names.some((n) => n.id === cid)) return out({ ok: false, kind: 'unsupported', message: 'That client is not available.' })
    const b = await loadBundle(c.supabase, cid, addDays(today, -119), today).catch(() => null)
    if (!b) return { ok: false, error: 'That client is not available.' }
    a = q.query === 'weekly_compare' ? runWeeklyCompare(b, q.metrics, q.weeks, H(cid)) : q.query === 'exercise_progress' ? runExerciseProgress(b, q.exercise, q.sessions, H(cid)) : runClientAdherence(b, H(cid))
    if (a.ok && !p.data.c) a = { ...a, answer: `${names.find((n) => n.id === cid)!.name}: ${a.answer}` }
  }
  await log(c.supabase, ws, 'question_answered', p.data.c, source, null, c.s.rule_version)
  return out(a)
}

// ---------- settings ----------
const settingsSchema = z.object({
  enabled: z.boolean(), reply_style: z.enum(['balanced', 'warm', 'direct', 'short']),
  summary_words: z.number().int().min(60).max(200), adherence_drop_pts: z.number().int().min(5).max(60), adherence_min_opps: z.number().int().min(2).max(14),
  plateau_min_exposures: z.number().int().min(3).max(10), plateau_min_days: z.number().int().min(14).max(90), quiet_days: z.number().int().min(3).max(21),
})
export async function saveAiSettings(ws: string, input: z.input<typeof settingsSchema>): Promise<{ ok: true; version: number } | Fail> {
  if (!uuid.safeParse(ws).success) return { ok: false, error: friendlyError(undefined) }
  const p = settingsSchema.safeParse(input)
  if (!p.success) return { ok: false, error: 'Check the numbers: each must be within the range shown.' }
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('set_ai_settings', { ws, ...p.data })
  if (error) return { ok: false, error: friendlyError(error.message) }
  revalidatePath(`/coach/${ws}`, 'layout')
  return { ok: true, version: data as number }
}

export type { Style }
