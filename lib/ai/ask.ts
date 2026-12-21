// G. Natural-language questions about client records, answered through a fixed, read-only catalogue of typed
// queries. A question becomes one allowlisted query with validated parameters (by the rules below, or by a
// language model choosing from the same catalogue); the query runs in plain code over records the database has
// already checked the coach may see. No generated SQL, no writes, no free-form tool use.
import { z } from 'zod'
import { addDays, weekStart } from '../domain/dates.ts'
import { fromKg, weightUnit } from '../domain/units.ts'
import type { Bundle } from './bundle.ts'
import { adherence, measureText, plateaus, range, short, trainingOutcomes, DEFAULT_RULES, type Hrefs } from './rules.ts'

export type RosterClient = { id: string; name: string; archived: boolean; joined: string
  planned: { session: string; date: string; planned: string }[]; workouts: { session: string; date: string }[]
  waiting: { id: string; week: string; submitted_at: string } | null; programme: { name: string; from: string; to: string | null } | null }
export type Roster = { today: string; clients: RosterClient[] }

export const METRICS = ['weight', 'steps', 'sleep_hours'] as const
const metric = z.enum(METRICS)
export const QUERY = z.discriminatedUnion('query', [
  z.object({ query: z.literal('training_below'), percent: z.number().int().min(1).max(100), days: z.number().int().min(7).max(56) }),
  z.object({ query: z.literal('awaiting_feedback') }),
  z.object({ query: z.literal('programmes_ending'), days: z.number().int().min(1).max(60) }),
  z.object({ query: z.literal('weekly_compare'), client: z.string().min(1), metrics: z.array(metric).min(1).max(3), weeks: z.number().int().min(2).max(8) }),
  z.object({ query: z.literal('exercise_progress'), client: z.string().min(1), exercise: z.string().min(2).max(60), sessions: z.number().int().min(2).max(12) }),
  z.object({ query: z.literal('client_adherence'), client: z.string().min(1) }),
])
export type Query = z.infer<typeof QUERY>
export const CLIENT_QUERIES = new Set(['weekly_compare', 'exercise_progress', 'client_adherence'])

export const CATALOGUE = `Queries you may choose (exactly one):
- training_below {percent, days}: clients who logged fewer than percent of their planned workouts in the last days.
- awaiting_feedback {}: clients with a submitted check-in still waiting for the coach's reply.
- programmes_ending {days}: clients whose current programme ends within the next days.
- weekly_compare {client, metrics: [weight|steps|sleep_hours], weeks}: one client's weekly averages over the last complete weeks.
- exercise_progress {client, exercise, sessions}: whether one client's exercise has progressed over the last comparable sessions.
- client_adherence {client}: one client's adherence measures, last 14 complete days against the 14 before.
For client use the placeholder given (such as "C1") or "this_client". If the question needs something not in the list, return {"query":"unsupported","missing":"..."}.
If a name could be more than one client, return {"query":"clarify","options":[placeholders]}.`

const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14 }
const numIn = (s: string | undefined) => (s === undefined ? null : /^\d+$/.test(s) ? Number(s) : WORDS[s] ?? null)

export type Parsed = { ok: true; q: Query } | { ok: false; kind: 'unsupported'; missing: string } | { ok: false; kind: 'clarify'; options: string[] }

// Finds which authorised client a question names. Full names first, then a first name that is unique.
export function resolveClient(question: string, roster: { id: string; name: string }[]): { id: string } | { ambiguous: string[] } | null {
  const q = ` ${question.toLocaleLowerCase('en-GB').replace(/[^\p{L}\p{N}' ]/gu, ' ')} `
  const full = roster.filter((c) => q.includes(` ${c.name.toLocaleLowerCase('en-GB')} `))
  if (full.length === 1) return { id: full[0]!.id }
  if (full.length > 1) return { ambiguous: full.map((c) => c.id) }
  const first = roster.filter((c) => { const f = c.name.split(/\s+/)[0]!.toLocaleLowerCase('en-GB'); return f.length > 1 && q.includes(` ${f} `) || q.includes(` ${f}'s `) })
  if (first.length === 1) return { id: first[0]!.id }
  if (first.length > 1) return { ambiguous: first.map((c) => c.id) }
  return null
}

// The rules parser: recognises the supported question shapes in plain English.
export function parseQuestion(question: string, scope: { client: string | null; roster: { id: string; name: string }[]; exercises?: string[] }): Parsed {
  const q = question.toLocaleLowerCase('en-GB').replace(/\s+/g, ' ').trim()
  const client = () => {
    if (scope.client) return { id: scope.client }
    return resolveClient(question, scope.roster)
  }
  let m
  if ((m = q.match(/(?:(?:fewer|less) than|below|under) (\d{1,3}) ?(?:%|per ?cent).*?(?:(?:workouts?|sessions?|training).*?)?(?:last|past) (\d+|\w+) days/))) {
    const d = numIn(m[2]); if (d) return { ok: true, q: { query: 'training_below', percent: Math.min(100, Number(m[1])), days: Math.min(56, Math.max(7, d)) } }
  }
  if (/(need|needs|waiting|awaiting|still).*(feedback|reply|response)|submitted a check-?in/.test(q)) return { ok: true, q: { query: 'awaiting_feedback' } }
  if ((m = q.match(/programmes? .*(?:finish|end)s?.*(?:next|within) (\d+|\w+) days/))) { const d = numIn(m[1]); if (d) return { ok: true, q: { query: 'programmes_ending', days: Math.min(60, d) } } }
  const wantsCompare = /compare|average|averages|trend/.test(q) && /(weight|steps|sleep)/.test(q)
  const ex = scope.exercises?.find((e) => q.includes(e.toLocaleLowerCase('en-GB'))) ?? (q.match(/(bench press|squat|deadlift|overhead press|row|pull-?up|hip thrust|lunge|bench)/)?.[1] ?? null)
  const wantsProgress = /progress|improv|stall|plateau|stronger/.test(q) && ex
  const wantsAdh = /adherence|consisten|missed|completion|on track/.test(q)
  if (wantsCompare || wantsProgress || wantsAdh) {
    const c = client()
    if (!c) return { ok: false, kind: 'unsupported', missing: 'Which client? Ask from their profile, or include their name.' }
    if ('ambiguous' in c) return { ok: false, kind: 'clarify', options: c.ambiguous }
    if (wantsCompare) {
      const metrics = METRICS.filter((k) => q.includes(k === 'sleep_hours' ? 'sleep' : k))
      const w = numIn(q.match(/(?:last|past) (\d+|\w+) (?:complete |full )?weeks/)?.[1])
      return { ok: true, q: { query: 'weekly_compare', client: c.id, metrics: metrics.length ? metrics : ['weight'], weeks: Math.min(8, Math.max(2, w ?? 4)) } }
    }
    if (wantsProgress) {
      const n = numIn(q.match(/(?:last|past) (\d+|\w+) (?:comparable )?sessions/)?.[1])
      return { ok: true, q: { query: 'exercise_progress', client: c.id, exercise: ex!, sessions: Math.min(12, Math.max(2, n ?? 6)) } }
    }
    return { ok: true, q: { query: 'client_adherence', client: c.id } }
  }
  return { ok: false, kind: 'unsupported', missing: 'I can answer questions about planned workouts completed, check-ins waiting for feedback, programmes ending, weekly averages of weight, steps or sleep, exercise progress and adherence. Nutrition, messages and photos are not searchable yet.' }
}

export type Row = { id: string; name: string; value: string; href: string }
export type Answer = {
  ok: true; query: Query['query']; answer: string; window: string; sample: string; caveats: string[]
  rows: Row[]; listHref: string | null; listCount: number | null
} | { ok: false; kind: 'unsupported' | 'clarify' | 'error'; message: string; options?: { id: string; name: string }[] }

// Training completion for every authorised, active client.
export function runTrainingBelow(r: Roster, percent: number, days: number, href: (id: string) => string): Answer {
  const from = addDays(r.today, -days), to = addDays(r.today, -1)
  const rows: { id: string; name: string; value: string; href: string; pct: number }[] = []
  let none = 0, considered = 0
  for (const c of r.clients.filter((x) => !x.archived)) {
    const b = { client: { id: c.id, goal: '', joined: c.joined, archived: false, time_zone: '', units: 'metric' as const },
      occurrences: c.planned.map((p) => ({ rule: '', session: p.session, planned: p.planned, date: p.date, moved: p.date !== p.planned, weekday: 0 })),
      workouts: c.workouts.map((w, i) => ({ id: `${c.id}:${i}`, session: w.session, version_id: '', date: w.date, completed_at: w.date, sets: [] })) }
    const o = trainingOutcomes(b, from, to, r.today)
    const done = o.filter((x) => x.outcome === 'done').length, den = o.filter((x) => x.outcome === 'done' || x.outcome === 'not_logged').length
    if (!den) { none++; continue }
    considered++
    const pct = Math.round((done / den) * 1000) / 10
    if (pct < percent) rows.push({ id: c.id, name: c.name, value: `${done}/${den} (${pct}%)`, href: href(c.id), pct })
  }
  rows.sort((a, b) => a.pct - b.pct || a.name.localeCompare(b.name))
  const caveats = [`${none} active client${none === 1 ? '' : 's'} had no planned sessions in the window and ${none === 1 ? 'is' : 'are'} not counted.`, 'A session from yesterday that is not logged yet is still in its grace period and is not counted as missed.']
  return { ok: true, query: 'training_below', answer: rows.length ? `${rows.length} of ${considered} clients with planned sessions logged fewer than ${percent}% of them.` : `None of the ${considered} clients with planned sessions logged fewer than ${percent}% of them.`,
    window: `${range(from, to)} (last ${days} complete days)`, sample: `${considered} client${considered === 1 ? '' : 's'} with planned sessions`, caveats, rows: rows.map(({ pct: _p, ...x }) => x), listHref: null, listCount: null }
}

export function runAwaitingFeedback(r: Roster, review: (id: string) => string, listHref: string): Answer {
  const rows = r.clients.filter((c) => c.waiting).sort((a, b) => a.waiting!.submitted_at.localeCompare(b.waiting!.submitted_at))
    .map((c) => ({ id: c.id, name: c.name, value: `Week of ${short(c.waiting!.week)}, sent ${short(c.waiting!.submitted_at.slice(0, 10))}`, href: review(c.waiting!.id) }))
  return { ok: true, query: 'awaiting_feedback', answer: rows.length ? `${rows.length} client${rows.length === 1 ? '' : 's'} sent a check-in that still needs your feedback.` : 'Every submitted check-in has your feedback.',
    window: `As of today, ${short(r.today)}`, sample: `${r.clients.length} client${r.clients.length === 1 ? '' : 's'} you coach, archived included`, caveats: rows.some(() => true) ? ['Oldest first. Saved drafts still count as waiting until they are sent.'] : [],
    rows, listHref, listCount: rows.length }
}

export function runProgrammesEnding(r: Roster, days: number, href: (id: string) => string): Answer {
  const to = addDays(r.today, days)
  const rows = r.clients.filter((c) => !c.archived && c.programme?.to && c.programme.to >= r.today && c.programme.to <= to)
    .sort((a, b) => a.programme!.to!.localeCompare(b.programme!.to!)).map((c) => ({ id: c.id, name: c.name, value: `${c.programme!.name}, ends ${short(c.programme!.to!)}`, href: href(c.id) }))
  const open = r.clients.filter((c) => !c.archived && c.programme && !c.programme.to).length
  return { ok: true, query: 'programmes_ending', answer: rows.length ? `${rows.length} programme${rows.length === 1 ? '' : 's'} end${rows.length === 1 ? 's' : ''} in the next ${days} days.` : `No current programme ends in the next ${days} days.`,
    window: range(r.today, to), sample: `${r.clients.filter((c) => !c.archived && c.programme).length} active clients with a current programme`,
    caveats: open ? [`${open} current programme${open === 1 ? ' has' : 's have'} no end date, so ${open === 1 ? 'it is' : 'they are'} not counted. An end date is set when you assign the next programme.`] : [], rows, listHref: null, listCount: null }
}

export function runWeeklyCompare(b: Bundle, metrics: (typeof METRICS)[number][], weeks: number, h: Hrefs): Answer {
  const last = addDays(weekStart(b.today), -7)
  const starts = Array.from({ length: weeks }, (_, i) => addDays(last, -7 * (weeks - 1 - i)))
  const u = b.client.units
  const enabled = (k: string) => { const m = b.metrics.find((x) => x.key === k); return m ? m.enabled : k !== 'weight' }
  const rows: Row[] = []
  const caveats: string[] = []
  for (const k of metrics) {
    if (!enabled(k)) { caveats.push(`${k === 'sleep_hours' ? 'Sleep' : k[0]!.toUpperCase() + k.slice(1)} is switched off for this client.`); continue }
    const parts = starts.map((s) => {
      const v = b.observations.filter((o) => o.key === k && o.date >= s && o.date <= addDays(s, 6)).map((o) => o.value)
      if (!v.length) return `w/c ${short(s)}: no entries`
      const m = v.reduce((a, c) => a + c, 0) / v.length
      const shown = k === 'weight' ? `${fromKg(m, u)} ${weightUnit(u)}` : k === 'steps' ? Math.round(m).toLocaleString('en-GB') : `${Math.round(m * 10) / 10} h`
      return `w/c ${short(s)}: ${shown} (${v.length} of 7 days)`
    })
    const sparse = starts.filter((s) => b.observations.filter((o) => o.key === k && o.date >= s && o.date <= addDays(s, 6)).length < 3).length
    if (sparse) caveats.push(`${k === 'sleep_hours' ? 'Sleep' : k[0]!.toUpperCase() + k.slice(1)}: ${sparse} of ${weeks} weeks have fewer than 3 days recorded, so those averages are less reliable.`)
    rows.push({ id: k, name: k === 'sleep_hours' ? 'Sleep' : k[0]!.toUpperCase() + k.slice(1), value: parts.join(' · '), href: h.progress })
  }
  return { ok: true, query: 'weekly_compare', answer: rows.length ? `Weekly averages for the last ${weeks} complete weeks, each over the days that have an entry.` : 'None of those measures is switched on for this client.',
    window: range(starts[0]!, addDays(last, 6)), sample: `${weeks} complete weeks (Monday to Sunday, ${b.client.time_zone})`, caveats, rows, listHref: null, listCount: null }
}

export function runExerciseProgress(b: Bundle, exercise: string, sessions: number, h: Hrefs): Answer {
  const want = exercise.toLocaleLowerCase('en-GB')
  const match = b.exercises.filter((e) => e.name.toLocaleLowerCase('en-GB').includes(want))
  if (!match.length) return { ok: false, kind: 'unsupported', message: `No exercise called “${exercise}” in this client's programme or recent workouts.` }
  if (match.length > 1 && !match.some((e) => e.name.toLocaleLowerCase('en-GB') === want)) return { ok: false, kind: 'clarify', message: `Which exercise do you mean? ${match.map((e) => e.name).join(', ')}.` }
  const ex = match.find((e) => e.name.toLocaleLowerCase('en-GB') === want) ?? match[0]!
  const groups = plateaus(b, { ...DEFAULT_RULES, plateau_min_exposures: 2, plateau_min_days: 0 }).filter((p) => p.exercise === ex.id)
  if (!groups.length || !groups.some((g) => g.exposures.length)) return { ok: true, query: 'exercise_progress', answer: `No comparable working sets of ${ex.name} are logged in the last 120 days.`, window: 'Last 120 days', sample: '0 sessions', caveats: [], rows: [], listHref: null, listCount: null }
  const g = [...groups].sort((a, z) => z.exposures.length - a.exposures.length)[0]!
  const exps = g.exposures.filter((e) => !e.maintenance).slice(-sessions)
  const rows = exps.map((e) => ({ id: e.workout, name: short(e.date), value: `${e.kg} kg × ${e.reps}`, href: `${h.training}#ai-plateau` }))
  const first = exps[0], last = exps[exps.length - 1]
  let verdict = 'Not enough comparable sessions to judge.'
  if (first && last && exps.length >= 2) {
    const up = (last.kg > first.kg && last.reps >= first.reps) || (last.kg >= first.kg && last.reps > first.reps)
    const down = (last.kg < first.kg && last.reps <= first.reps) || (last.kg <= first.kg && last.reps < first.reps)
    verdict = up ? `Yes: best working set went from ${first.kg} kg × ${first.reps} to ${last.kg} kg × ${last.reps}.` : down ? `No: best working set went from ${first.kg} kg × ${first.reps} to ${last.kg} kg × ${last.reps}.`
      : first.kg === last.kg && first.reps === last.reps ? `No change: ${first.kg} kg × ${first.reps} at both ends.` : `Mixed: load and reps moved in opposite directions (${first.kg} kg × ${first.reps} to ${last.kg} kg × ${last.reps}), so it can't be called either way.`
  }
  const caveats = [`Only sets logged against the ${g.repRange}-rep prescription are compared; warm-ups, substitutions and empty sets are left out.`]
  if (exps.length < sessions) caveats.push(`Only ${exps.length} comparable session${exps.length === 1 ? '' : 's'} found, not ${sessions}.`)
  return { ok: true, query: 'exercise_progress', answer: `${ex.name}: ${verdict}`, window: first && last ? range(first.date, last.date) : 'Last 120 days', sample: `${exps.length} comparable session${exps.length === 1 ? '' : 's'}`, caveats, rows, listHref: null, listCount: null }
}

export function runClientAdherence(b: Bundle, h: Hrefs): Answer {
  const ms = adherence(b, DEFAULT_RULES)
  const rows = ms.map((m) => ({ id: m.key, name: m.label, value: measureText(m).replace(`${m.label}: `, '') + (m.note ? ` (${m.note})` : ''), href: m.key === 'training' ? h.training : m.key === 'habits' ? h.habits : m.key === 'checkins' ? h.checkins : h.progress }))
  const flagged = ms.filter((m) => m.flagged)
  const w = ms[0]?.window
  return { ok: true, query: 'client_adherence', answer: flagged.length ? `${flagged.length} measure${flagged.length === 1 ? '' : 's'} dropped by ${DEFAULT_RULES.adherence_drop_pts} points or more: ${flagged.map((m) => m.label.toLowerCase()).join(', ')}.` : 'No measure dropped by 20 points or more.',
    window: w ? `${range(w.prev.from, w.prev.to)} against ${range(w.cur.from, w.cur.to)} (check-ins: the last 4 due weeks against the 4 before)` : '', sample: 'Each measure shows its own count', caveats: [], rows, listHref: null, listCount: null }
}
