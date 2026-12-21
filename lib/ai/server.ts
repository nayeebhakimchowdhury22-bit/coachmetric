import 'server-only'
import { cache } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { addDays } from '@/lib/domain/dates'
import { parseBundle, type Bundle } from './bundle'
import { DEFAULT_RULES, hrefsFor, signalsFor, type Fact, type RuleSettings, type SignalOut } from './rules'
import { summarise, draftFacts, draftReply, trimWords, type Period, type Summary, type Style, type DraftFacts } from './compose'
import { makeProvider, parseJsonObject, GUARD, type AiProvider, type AiRequest, type AiResult } from './provider'
import { verifySummary, verifyDraft } from './verify'

// Server side of AI-assisted coaching: settings, data loading, provider calls with their cap, verification and
// fallback, and storing results. Every read runs as the signed-in coach, so the database decides access.

export type AiSettings = RuleSettings & { enabled: boolean; reply_style: Style }
export const SIGNAL_KINDS = ['adherence', 'plateau', 'engagement', 'concern'] as const

// The workspace switch and rules. A missing table (migration not applied yet) reads as off.
export const aiSettings = cache(async (supabase: SupabaseClient, ws: string): Promise<AiSettings | null> => {
  const { data, error } = await supabase.from('ai_settings').select('enabled, reply_style, summary_words, adherence_drop_pts, adherence_min_opps, plateau_min_exposures, plateau_min_days, quiet_days, rule_version').eq('workspace_id', ws).maybeSingle()
  if (error || !data) return null
  return data as AiSettings
})
export async function aiOn(supabase: SupabaseClient, ws: string): Promise<AiSettings | null> {
  const s = await aiSettings(supabase, ws)
  return s?.enabled ? s : null
}

export function providerStatus(): { configured: boolean; name: string | null; model: string | null } {
  const p = provider()
  return { configured: !!p, name: p?.name ?? null, model: p?.model ?? null }
}
let memo: { p: AiProvider | null } | null = null
function provider(): AiProvider | null {
  if (memo) return memo.p
  const e = env()
  memo = { p: e.AI_PROVIDER === 'anthropic' ? makeProvider({ provider: 'anthropic', apiKey: e.ANTHROPIC_API_KEY, model: e.AI_MODEL, timeoutMs: e.AI_TIMEOUT_MS, baseURL: e.AI_PROVIDER_BASE }) : null }
  return memo.p
}

// One provider call under the workspace's daily cap. Failures are counted and never thrown: the caller falls back.
async function callModel(supabase: SupabaseClient | null, ws: string, req: AiRequest, take: () => Promise<boolean>): Promise<AiResult> {
  const p = provider()
  if (!p) return { ok: false, error: 'not_configured', model: null }
  if (!(await take().catch(() => false))) return { ok: false, error: 'over_cap', model: p.model }
  const r = await p.generate(req)
  if (supabase) await supabase.rpc('ai_record_usage', { ws, input_tokens: r.ok ? r.inputTokens : 0, output_tokens: r.ok ? r.outputTokens : 0, failed: !r.ok }).then(() => null, () => null)
  if (!r.ok) console.warn('ai provider call failed', { task: req.task, error: r.error })
  return r
}
const coachTake = (supabase: SupabaseClient, ws: string) => async () => {
  const { data, error } = await supabase.rpc('ai_take_call', { ws, cap: env().AI_DAILY_CALL_CAP ?? 300 })
  return !error && data === true
}

export async function loadBundle(supabase: SupabaseClient, client: string, from: string, to: string): Promise<Bundle> {
  const { data, error } = await supabase.rpc('ai_client_bundle', { client, from_d: from, to_d: to })
  if (error) throw new Error(error.message.includes('forbidden') ? 'forbidden' : 'load_failed')
  return parseBundle(data)
}
// The window every rule needs: 120 days back covers plateaus (21+ days), adherence (28) and comparisons.
export const bundleRange = (today: string) => ({ from: addDays(today, -119), to: today })

// Facts sent to a provider: the fact text and numbers only. No names, ids or links.
const forModel = (facts: Fact[]) => facts.map((f) => ({ id: f.id, metric: f.metric, fact: f.text, period: f.period, coverage: f.coverage, tone: f.tone }))

export type SummaryView = { body: string; source: 'rules' | 'model'; model: string | null; facts: Fact[]; coverage: string; label: string; period: Period; hash: string; fallback: string | null }

// A: builds the summary from the rules, then (if a provider is configured) asks the model to phrase the same four
// parts, and keeps the model's wording only if every number and citation checks out.
export async function buildSummary(supabase: SupabaseClient | null, ws: string, b: Bundle, p: Period, s: RuleSettings, take?: () => Promise<boolean>): Promise<SummaryView> {
  const h = hrefsFor(ws, b.client.id)
  const sum: Summary = summarise(b, p, s, h)
  const base: SummaryView = { body: sum.body, source: 'rules', model: null, facts: sum.facts, coverage: sum.coverage, label: sum.label, period: p, hash: sum.hash, fallback: null }
  if (!sum.facts.length) return base
  const r = await callModel(supabase, ws, { task: 'summary', maxTokens: 2000, input: { period: `${p.start} to ${p.end}`, label: sum.label, facts: forModel(sum.facts), max_words: s.summary_words - 12 },
    system: `${GUARD}\nWrite a private weekly summary for the coach about one client (call them "the client"). Return {"win","change","question","follow_up","cites"}: win = one meaningful win; change = the most relevant change; question = one question for the coach to ask; follow_up = one practical follow-up; cites = fact ids used. Do not treat weight loss as progress unless the fact says it matches the goal.` },
    take ?? (supabase ? coachTake(supabase, ws) : async () => false))
  if (!r.ok) return { ...base, fallback: r.error === 'not_configured' ? null : r.error }
  const v = verifySummary(parseJsonObject(r.text), sum.facts, s.summary_words)
  if (!v.ok) { console.warn('ai summary rejected', { reason: v.reason }); return { ...base, fallback: v.reason } }
  const body = trimWords([`${sum.label}: ${sum.body.split('\n')[0]!.replace(/^[^:]+: /, '')}`, `Win: ${v.value.win}`, `Change: ${v.value.change}`, `Ask: ${v.value.question}`, `Next: ${v.value.follow_up}`].join('\n'), s.summary_words)
  return { ...base, body, source: 'model', model: r.model }
}

export async function storeSummary(supabase: SupabaseClient, ws: string, client: string, v: SummaryView, rv: number) {
  const { data, error } = await supabase.rpc('save_ai_summary', { ws, client, p_start: v.period.start, p_end: v.period.end, p_body: v.body,
    p_facts: v.facts.map((f) => ({ id: f.id, metric: f.metric, text: f.text, href: f.href, period: f.period, coverage: f.coverage })), p_coverage: v.coverage.slice(0, 300),
    p_source: v.source, p_model: v.model, p_rule_version: rv, p_hash: v.hash })
  if (error) throw new Error('save_failed')
  return data as number
}

export async function syncSignals(supabase: SupabaseClient, ws: string, b: Bundle, s: RuleSettings): Promise<SignalOut[]> {
  const sig = signalsFor(b, s, hrefsFor(ws, b.client.id))
  const { error } = await supabase.rpc('sync_ai_signals', { ws, client: b.client.id, kinds: [...SIGNAL_KINDS], signals: sig, p_rule_version: s.rule_version })
  if (error) throw new Error('save_failed')
  return sig
}

export type DraftView = { variants: Record<Style, string>; source: 'rules' | 'model'; model: string | null; facts: Fact[]; concern: boolean; fallback: string | null; preferred: Style }

// C: a reply in the coach's saved style plus shorter, warmer and more direct versions. The client's first name
// is never sent to a provider: the model writes [name] and the app fills it in after verification.
export async function buildDraft(supabase: SupabaseClient, ws: string, b: Bundle, checkin: string, first: string, style: Style): Promise<DraftView | null> {
  const d: DraftFacts | null = draftFacts(b, checkin, first, hrefsFor(ws, b.client.id))
  if (!d) return null
  const rules = { balanced: draftReply(d, 'balanced'), short: draftReply(d, 'short'), warm: draftReply(d, 'warm'), direct: draftReply(d, 'direct') }
  const base: DraftView = { variants: rules, source: 'rules', model: null, facts: d.facts, concern: !!d.concern, fallback: null, preferred: style }
  const low = d.lowAnswer ? [d.lowAnswer.value, d.lowAnswer.of] : []
  const r = await callModel(supabase, ws, { task: 'draft', maxTokens: 3000, input: { facts: forModel(d.facts), low_answer: d.lowAnswer, concern: !!d.concern, styles: ['balanced', 'short', 'warm', 'direct'], preferred: style },
    system: `${GUARD}\nDraft a short, personal reply from the coach to their client about this week's check-in. Address the client as [name]. Each version: one specific acknowledgement, one practical next step, one open question. Return {"balanced","short","warm","direct"} as strings. short = under 40 words; warm = friendlier; direct = plainer. If concern is true, the next step is only to talk about it.` },
    coachTake(supabase, ws))
  if (!r.ok) return { ...base, fallback: r.error === 'not_configured' ? null : r.error }
  const raw = parseJsonObject(r.text)
  const out = {} as Record<Style, string>
  for (const k of ['balanced', 'short', 'warm', 'direct'] as const) {
    const v = verifyDraft(raw ? { reply: raw[k] } : null, d.facts, low)
    if (!v.ok || !v.value.includes('[name]') && !/^(hi|hello|hey)\b/i.test(v.value)) { console.warn('ai draft rejected', { reason: v.ok ? 'no_name' : v.reason }); return { ...base, fallback: v.ok ? 'malformed' : v.reason } }
    out[k] = v.value.replaceAll('[name]', first)
  }
  return { ...base, variants: out, source: 'model', model: r.model }
}

export { DEFAULT_RULES }
