// The few changes in a check-in week worth reading first. Pure, so every line can be traced to the two records it
// compares. Direction words ("improved", "eased") are used only for the built-in questions with their original
// answers; anything a coach wrote themselves is stated plainly, before and after. Missing entries are never zero.
import type { FormQuestion } from './forms.ts'
import { signed, type AnswerChange, type WeightFlag } from './flags.ts'

export type Highlight = { key: string; text: string; tone: 'good' | 'watch' | 'plain'; score: number; href: string; metric: string | null }

const SCALES: Record<string, { name: string; labels: string[]; up: string; down: string; better: 1 | -1; metric: string | null }> = {
  sleep: { name: 'Sleep', labels: ['Poor', 'Fair', 'Good', 'Great'], up: 'improved', down: 'slipped', better: 1, metric: 'sleep_hours' },
  stress: { name: 'Stress', labels: ['Low', 'Moderate', 'High'], up: 'rose', down: 'eased', better: -1, metric: null },
  nutrition: { name: 'Nutrition plan adherence', labels: ['Under 50%', '50–70%', '70–90%', '90%+'], up: 'rose', down: 'fell', better: 1, metric: null },
  energy: { name: 'Energy', labels: ['1', '2', '3', '4', '5'], up: 'rose', down: 'fell', better: 1, metric: 'energy' },
  sessions: { name: 'Training sessions', labels: ['0', '1', '2', '3', '4+'], up: 'rose', down: 'fell', better: 1, metric: null },
}
const clean = (s: string) => s.replace(/[?.:]\s*$/, '')

export function answerHighlights(changes: AnswerChange[], form: FormQuestion[]): Highlight[] {
  const out: Highlight[] = []
  for (const c of changes) {
    if (c.status === 'same' || c.status === 'new' || c.status === 'written') continue
    const href = `#a-${c.key}`
    // A new injury matters more than any trend.
    if (c.key === 'challenge' && c.to === 'Niggle or injury') { out.push({ key: c.key, text: 'Biggest challenge is now a niggle or injury', tone: 'watch', score: 3, href, metric: null }); continue }
    const s = SCALES[c.key]
    const from = c.from.replace(/\/5$/, ''), to = c.to.replace(/\/5$/, '')
    const a = s ? s.labels.indexOf(from) : -1, b = s ? s.labels.indexOf(to) : -1
    if (s && a >= 0 && b >= 0) {
      const d = b - a
      out.push({ key: c.key, text: `${s.name} ${d > 0 ? s.up : s.down} from ${from} to ${to}`, tone: d * s.better > 0 ? 'good' : 'watch', score: 1 + Math.abs(d) / (s.labels.length - 1), href, metric: s.metric })
      continue
    }
    if (c.delta === null) continue
    const q = form.find((x) => x.key === c.key)
    const range = q?.kind === 'scale5' ? 4 : q?.kind === 'scale10' ? 9 : Math.max(Math.abs(Number.parseFloat(c.from)) || 1, 1)
    out.push({ key: c.key, text: `${clean(c.prompt)}: ${c.from} to ${c.to}`, tone: 'plain', score: Math.min(1, Math.abs(c.delta) / range), href, metric: null })
  }
  return out
}

export function weightHighlight(wf: WeightFlag | null, show: (kg: number) => number, unit: string): Highlight | null {
  if (!wf || wf.change_kg === null) return null
  const v = show(wf.change_kg)
  if (Math.abs(v) < 0.05) return null
  const pace = wf.pace === 'faster' ? ', faster than planned' : wf.pace === 'other_way' ? ', against the plan' : wf.pace === 'on_plan' ? ', on plan' : ''
  return { key: 'weight', text: `Weight ${v > 0 ? 'up' : 'down'} ${signed(Math.abs(v), 1).replace('+', '')} ${unit}${pace}`, tone: wf.pace === 'faster' || wf.pace === 'other_way' ? 'watch' : 'plain',
    score: wf.pace === 'faster' || wf.pace === 'other_way' ? 1.9 : 0.8, href: '#trend-h', metric: 'weight' }
}

// A daily measure compares only when both weeks have at least four entries.
export const MIN_DAYS = 4
export function dailyHighlight(key: 'steps' | 'sleep_hours', now: number[], before: number[]): Highlight | null {
  if (now.length < MIN_DAYS || before.length < MIN_DAYS) return null
  const mean = (x: number[]) => x.reduce((p, q) => p + q, 0) / x.length
  const a = mean(before), b = mean(now)
  if (key === 'steps') {
    if (a <= 0 || Math.abs(b - a) / a < 0.15) return null
    const n = (v: number) => (Math.round(v / 10) * 10).toLocaleString('en-GB')
    return { key, text: `Steps averaged ${n(b)} a day, ${b > a ? 'up' : 'down'} from ${n(a)}`, tone: b > a ? 'good' : 'watch', score: 1 + Math.min(1, Math.abs(b - a) / a) / 2, href: '#days-h', metric: 'steps' }
  }
  if (Math.abs(b - a) < 0.5) return null
  return { key, text: `Slept ${b.toFixed(1)} h a night, ${b > a ? 'up' : 'down'} from ${a.toFixed(1)} h`, tone: b > a ? 'good' : 'watch', score: 1 + Math.min(1, Math.abs(b - a) / 3), href: '#days-h', metric: 'sleep_hours' }
}

// At most three, biggest first, and never the same measure twice (an answer about sleep beats the sleep average).
export function topHighlights(all: (Highlight | null)[], max = 3): Highlight[] {
  const out: Highlight[] = []
  for (const h of all.filter((x): x is Highlight => !!x).sort((a, b) => b.score - a.score)) {
    if (h.metric && out.some((x) => x.metric === h.metric)) continue
    out.push(h)
    if (out.length === max) break
  }
  return out
}
