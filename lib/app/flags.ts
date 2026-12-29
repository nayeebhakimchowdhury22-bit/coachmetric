// CM09 progress observations for the coach. Pure functions over dated records, so every number
// can be traced back: each result carries its numerator, denominator and the dates it used.
// These are observations, never automatic messages to the client.
import { addDays, weekStart } from '../domain/dates.ts'
import type { FormQuestion as Question } from './forms.ts'

export type DayWeight = { date: string; kg: number }
export type Phase = { name: string; goal: 'lose' | 'gain' | 'maintain'; starts_on: string; ends_on: string | null; planned_rate_pct: number | null; baseline_kg: number | null }

export const MIN_DAYS_FOR_PACE = 4

export type WeekStat = { week_start: string; end: string; mean: number | null; days: number; sum: number }

// Seven local dates ending on the period end (Sunday of the check-in week). One weight per date.
export function weekStat(days: DayWeight[], week: string): WeekStat {
  const end = addDays(week, 6)
  const vals = days.filter((d) => d.date >= week && d.date <= end).map((d) => d.kg)
  const sum = vals.reduce((a, b) => a + b, 0)
  return { week_start: week, end, mean: vals.length ? sum / vals.length : null, days: vals.length, sum }
}

export type WeightFlag = {
  current: WeekStat
  previous: WeekStat
  change_kg: number | null          // current mean − previous mean
  rate_pct: number | null           // 100 × (current − previous) / previous; null without a positive baseline
  planned_pct: number | null        // signed: negative for a loss phase
  pace: 'faster' | 'on_plan' | 'slower' | 'other_way' | null
  pace_reason: string | null        // why pace is null when it is
  since_phase_kg: number | null     // current mean − phase starting weight
}

export function weightFlag(days: DayWeight[], week: string, phase: Phase | null): WeightFlag {
  const current = weekStat(days, week)
  const previous = weekStat(days, addDays(week, -7))
  const change_kg = current.mean !== null && previous.mean !== null ? current.mean - previous.mean : null
  const rate_pct = change_kg !== null && previous.mean !== null && previous.mean > 0 ? (100 * change_kg) / previous.mean : null
  const sign = phase?.goal === 'lose' ? -1 : phase?.goal === 'gain' ? 1 : 0
  const planned_pct = phase && phase.planned_rate_pct !== null && sign !== 0 ? sign * phase.planned_rate_pct : null

  let pace: WeightFlag['pace'] = null
  let pace_reason: string | null = null
  if (!phase || sign === 0) pace_reason = 'No loss or gain phase set.'
  else if (planned_pct === null) pace_reason = 'No planned weekly rate set.'
  else if (current.days < MIN_DAYS_FOR_PACE || previous.days < MIN_DAYS_FOR_PACE) pace_reason = `Needs at least ${MIN_DAYS_FOR_PACE} weigh-ins in each week.`
  else if (rate_pct === null) pace_reason = 'No earlier week to compare with.'
  else {
    // Compare in the intended direction only: how far the client moved the way the phase intends.
    const moved = sign * rate_pct
    const plan = Math.abs(planned_pct)
    pace = moved < 0 ? 'other_way' : moved > plan ? 'faster' : moved === plan ? 'on_plan' : 'slower'
  }

  const since_phase_kg = phase?.baseline_kg != null && current.mean !== null && week >= weekStart(phase.starts_on)
    ? current.mean - phase.baseline_kg : null
  return { current, previous, change_kg, rate_pct, planned_pct, pace, pace_reason, since_phase_kg }
}

export const PACE_LABEL: Record<NonNullable<WeightFlag['pace']>, (goal: Phase['goal']) => string> = {
  faster: (g) => (g === 'lose' ? 'Losing faster than planned' : 'Gaining faster than planned'),
  on_plan: () => 'On the planned rate',
  slower: (g) => (g === 'lose' ? 'Losing slower than planned' : 'Gaining slower than planned'),
  other_way: (g) => (g === 'lose' ? 'Moved up this week' : 'Moved down this week'),
}

// Display helpers. Rounding happens only here.
export const kg1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1)
export const signed = (n: number, digits: number) => {
  const r = Number(n.toFixed(digits))
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(digits)}`
}

// ---------- answer changes ----------
export type AnswerLike = { question_key: string; option_key: string | null; option_keys?: string[] | null; num_value?: number | string | null; text_value?: string | null }
export type AnswerChange = { key: string; prompt: string; from: string; to: string; delta: number | null; status: 'down' | 'up' | 'same' | 'changed' | 'new' | 'written' }

// Compares this week's answer with the previous check-in's answer to the same question key.
// Scales and numbers give a signed difference; choices compare by option order but carry no judgement.
// Written answers differ every week, so they are 'written', never a change.
export function answerChanges(current: Question[], cur: AnswerLike[], previous: Question[], prev: AnswerLike[]): AnswerChange[] {
  const out: AnswerChange[] = []
  for (const q of current) {
    const a = cur.find((x) => x.question_key === q.key)
    if (!a) continue
    const pq = previous.find((x) => x.key === q.key && x.kind === q.kind)
    const b = pq ? prev.find((x) => x.question_key === q.key) : undefined
    const text = (qq: Question, x: AnswerLike) => {
      if (x.text_value) return x.text_value
      if (x.num_value !== null && x.num_value !== undefined) {
        const n = Number(x.num_value)
        return qq.kind === 'scale5' ? `${n}/5` : qq.kind === 'scale10' ? `${n}/10` : `${n}${qq.unit ? ' ' + qq.unit : ''}`
      }
      if (x.option_keys?.length) return x.option_keys.map((k) => qq.options.find((o) => o.key === k)?.label ?? k).join(', ')
      return qq.options.find((o) => o.key === x.option_key)?.label ?? '–'
    }
    if (!b || !pq) { out.push({ key: q.key, prompt: q.prompt, from: '–', to: text(q, a), delta: null, status: 'new' }); continue }
    if (q.kind === 'text') { out.push({ key: q.key, prompt: q.prompt, from: text(pq, b), to: text(q, a), delta: null, status: 'written' }); continue }
    let delta: number | null = null
    let status: AnswerChange['status']
    if (a.num_value != null && b.num_value != null) {
      delta = Number(a.num_value) - Number(b.num_value)
      status = delta < 0 ? 'down' : delta > 0 ? 'up' : 'same'
    } else if (a.option_keys || b.option_keys) {
      const s1 = [...(a.option_keys ?? [])].sort().join(','), s2 = [...(b.option_keys ?? [])].sort().join(',')
      status = s1 === s2 ? 'same' : 'changed'
    } else {
      status = a.option_key === b.option_key ? 'same' : 'changed'
      // Options that are plain numbers (a 1–5 picker built as choices) compare as numbers.
      const f = text(pq, b), t = text(q, a)
      if (/^\d+(\.\d+)?$/.test(f) && /^\d+(\.\d+)?$/.test(t)) {
        delta = Number(t) - Number(f)
        status = delta < 0 ? 'down' : delta > 0 ? 'up' : 'same'
      }
    }
    out.push({ key: q.key, prompt: q.prompt, from: text(pq, b), to: text(q, a), delta, status })
  }
  return out
}
