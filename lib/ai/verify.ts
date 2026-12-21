// Checks model output against the verified facts before anything is shown. A reply that carries a number the
// facts don't contain, cites a fact that doesn't exist, or breaks the shape asked for is rejected, and the
// caller falls back to the deterministic text.
import type { Fact } from './rules.ts'

const NUM = /\d+(?:[.,]\d+)*/g
const norm = (s: string) => {
  const n = Number(s.replace(/,(?=\d{3}\b)/g, ''))
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : s
}

export function allowedNumbers(facts: Pick<Fact, 'text' | 'values' | 'period'>[], extra: (string | number)[] = []): Set<string> {
  const out = new Set<string>()
  for (const f of facts) {
    for (const m of `${f.text} ${f.period}`.match(NUM) ?? []) out.add(norm(m))
    for (const v of f.values) out.add(norm(String(v)))
  }
  for (const e of extra) for (const m of String(e).match(NUM) ?? []) out.add(norm(m))
  return out
}

export function unsupportedNumbers(text: string, allowed: Set<string>): string[] {
  return (text.match(NUM) ?? []).map(norm).filter((n) => !allowed.has(n))
}

// Text that should never reach a coach or a client from a model: markup, links, or claims of diagnosis.
const BANNED = /(<[a-z/][^>]*>|https?:\/\/|\bdiagnos\w*|\bovertrain\w*|\binjur(?:y|ed) (?:is|was) caused)/i
export function unsafeText(text: string): boolean { return BANNED.test(text) }

export type Verified<T> = { ok: true; value: T } | { ok: false; reason: 'malformed' | 'unsupported_number' | 'unknown_fact' | 'unsafe' | 'too_long' }

// A summary from the model: four short fields, each citing fact ids. Every number must be in the facts.
export function verifySummary(raw: Record<string, unknown> | null, facts: Fact[], maxWords: number): Verified<{ win: string; change: string; question: string; follow_up: string; cites: string[] }> {
  if (!raw) return { ok: false, reason: 'malformed' }
  const fields = ['win', 'change', 'question', 'follow_up'] as const
  if (!fields.every((k) => typeof raw[k] === 'string' && (raw[k] as string).trim().length > 0 && (raw[k] as string).length <= 400)) return { ok: false, reason: 'malformed' }
  const cites = Array.isArray(raw.cites) ? raw.cites.filter((x): x is string => typeof x === 'string') : []
  const ids = new Set(facts.map((f) => f.id))
  if (cites.some((c) => !ids.has(c))) return { ok: false, reason: 'unknown_fact' }
  const text = fields.map((k) => raw[k] as string).join(' ')
  if (text.split(/\s+/).length > maxWords) return { ok: false, reason: 'too_long' }
  if (unsafeText(text)) return { ok: false, reason: 'unsafe' }
  if (unsupportedNumbers(text, allowedNumbers(facts)).length) return { ok: false, reason: 'unsupported_number' }
  return { ok: true, value: { win: (raw.win as string).trim(), change: (raw.change as string).trim(), question: (raw.question as string).trim(), follow_up: (raw.follow_up as string).trim(), cites } }
}

// A reply draft from the model. The client's name is a placeholder the app fills in after verification.
export function verifyDraft(raw: Record<string, unknown> | null, facts: Fact[], extraAllowed: (string | number)[] = []): Verified<string> {
  if (!raw || typeof raw.reply !== 'string') return { ok: false, reason: 'malformed' }
  const t = raw.reply.trim()
  if (t.length < 20 || t.length > 900) return { ok: false, reason: t.length > 900 ? 'too_long' : 'malformed' }
  if (unsafeText(t)) return { ok: false, reason: 'unsafe' }
  if (unsupportedNumbers(t, allowedNumbers(facts, extraAllowed)).length) return { ok: false, reason: 'unsupported_number' }
  return { ok: true, value: t }
}
