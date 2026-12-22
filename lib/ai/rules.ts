// Deterministic rules behind AI-assisted coaching. Every date, count, ratio and trigger is computed here, in
// plain code with tests; a language model only ever explains or drafts from the facts these functions return.
// Thresholds are the configurable starting defaults from ai_settings; existing product rules are not changed.
import { DEFAULT_DAY, dayName, dueDate } from '../app/checkin-day.ts'
import { rxNumber, weekOn } from '../app/weekly.ts'
import { addDays, weekStart } from '../domain/dates.ts'
import type { Bundle, LoggedSetRow } from './bundle.ts'

export type RuleSettings = {
  rule_version: number
  summary_words: number
  adherence_drop_pts: number
  adherence_min_opps: number
  plateau_min_exposures: number
  plateau_min_days: number
  quiet_days: number
}
export const DEFAULT_RULES: RuleSettings = { rule_version: 1, summary_words: 120, adherence_drop_pts: 20, adherence_min_opps: 4, plateau_min_exposures: 4, plateau_min_days: 21, quiet_days: 7 }

// A verified fact: what was measured, its value and units, over which period, how complete the data is,
// and where the coach can check it. Every number a summary, draft or answer shows must come from one of these.
export type Fact = { id: string; metric: string; text: string; values: number[]; unit: string; period: string; coverage: string | null; href: string; tone?: 'win' | 'change' | 'gap' | 'concern' | 'info' }

const dayCount = (from: string, to: string) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1
const inRange = (d: string, from: string, to: string) => d >= from && d <= to
export const pctOf = (num: number, den: number) => (den ? Math.round((num / den) * 1000) / 10 : null)
const fmtPct = (p: number | null) => (p === null ? 'n/a' : `${Number.isInteger(p) ? p : p.toFixed(1)}%`)
export const short = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const range = (from: string, to: string) => `${short(from)} to ${short(to)}`

// ---------- B. adherence ----------
export type Outcome = 'done' | 'not_logged' | 'pending' | 'unknown'
export type Window = { from: string; to: string }
// The last N complete local days, and the N before them. Today is never complete, so it is never counted.
export function windows(today: string, days = 14): { cur: Window; prev: Window } {
  const curTo = addDays(today, -1), curFrom = addDays(today, -days)
  return { cur: { from: curFrom, to: curTo }, prev: { from: addDays(curFrom, -days), to: addDays(curFrom, -1) } }
}

// Each planned session gets one outcome. A logged workout of the same session within three days either side
// counts for the nearest planned date only, so a rescheduled session is never counted twice. Cancelled or
// superseded sessions are not opportunities at all. A session from the last day keeps a grace period: an
// unsynced log on the client's phone must never become a confirmed miss.
export function trainingOutcomes(b: Pick<Bundle, 'occurrences' | 'workouts' | 'client'>, from: string, to: string, today: string) {
  const occ = b.occurrences.filter((o) => inRange(o.date, from, to) && o.status !== 'cancelled' && o.date >= b.client.joined).sort((a, c) => a.date.localeCompare(c.date))
  const used = new Set<string>()
  const out: { date: string; session: string; outcome: Outcome; workout: string | null }[] = []
  // First pass: a workout on the planned day belongs to that day. Second pass: a workout on a day with no plan for
  // that session counts for the nearest unmatched planned date within three days.
  const planned = new Set(b.occurrences.filter((o) => o.status !== 'cancelled').map((o) => `${o.session}|${o.date}`))
  const match = new Map<number, string>()
  occ.forEach((o, i) => {
    if (o.status === 'unknown') return
    const w = b.workouts.find((x) => x.session === o.session && x.date === o.date && !used.has(x.id))
    if (w) { used.add(w.id); match.set(i, w.id) }
  })
  occ.forEach((o, i) => {
    if (o.status === 'unknown' || match.has(i)) return
    const w = b.workouts.filter((x) => x.session === o.session && !used.has(x.id) && !planned.has(`${x.session}|${x.date}`) && Math.abs(dayCount(o.date, x.date) - 1) <= 3)
      .sort((x, y) => Math.abs(dayCount(o.date, x.date) - 1) - Math.abs(dayCount(o.date, y.date) - 1) || x.date.localeCompare(y.date))[0]
    if (w) { used.add(w.id); match.set(i, w.id) }
  })
  occ.forEach((o, i) => {
    if (o.status === 'unknown') return out.push({ date: o.date, session: o.session, outcome: 'unknown', workout: null })
    const w = match.get(i)
    out.push({ date: o.date, session: o.session, outcome: w ? 'done' : o.date >= addDays(today, -1) ? 'pending' : 'not_logged', workout: w ?? null })
  })
  return out
}

export type Measure = {
  key: 'training' | 'checkins' | 'habits' | 'logging' | 'steps_target'
  label: string
  cur: { num: number; den: number; pending: number; unknown: number } | null
  prev: { num: number; den: number; pending: number; unknown: number } | null
  curPct: number | null; prevPct: number | null; dropPts: number | null
  flagged: boolean
  note: string | null // why a claim is suppressed, or what is missing
  window: { cur: Window; prev: Window }
}
const count = (xs: Outcome[]) => ({ num: xs.filter((x) => x === 'done').length, den: xs.filter((x) => x === 'done' || x === 'not_logged').length,
  pending: xs.filter((x) => x === 'pending').length, unknown: xs.filter((x) => x === 'unknown').length })

function judge(key: Measure['key'], label: string, w: { cur: Window; prev: Window }, cur: Outcome[], prev: Outcome[], s: RuleSettings, extraNote: string | null = null): Measure {
  const c = count(cur), p = count(prev)
  const curPct = pctOf(c.num, c.den), prevPct = pctOf(p.num, p.den)
  const dropPts = curPct !== null && prevPct !== null ? Math.round((prevPct - curPct) * 10) / 10 : null
  let note = extraNote
  const unreliable = (x: typeof c) => x.pending + x.unknown > 0 && (x.pending + x.unknown) / (x.den + x.pending + x.unknown) > 0.25
  if (!note && (c.den < s.adherence_min_opps || p.den < s.adherence_min_opps)) note = `Fewer than ${s.adherence_min_opps} opportunities in one of the two periods, so no trend is claimed.`
  if (!note && (unreliable(c) || unreliable(p))) note = `Over a quarter of the outcomes are still syncing or unknown, so no trend is claimed.`
  const flagged = !note && dropPts !== null && dropPts >= s.adherence_drop_pts
  return { key, label, cur: c, prev: p, curPct, prevPct, dropPts, flagged, note, window: w }
}

// The last day a weekly check-in still counts as on time: the day after the client's check-in day, and never
// before the Tuesday after the week.
export const checkinDeadline = (day: number = DEFAULT_DAY) => (week: string) => {
  const next = addDays(dueDate(week, day), 1), tuesday = addDays(week, 8)
  return next > tuesday ? next : tuesday
}

export function adherence(b: Bundle, s: RuleSettings): Measure[] {
  const today = b.today
  const w = windows(today, 14)
  const out: Measure[] = []
  // Training: planned sessions logged.
  const t = (x: Window) => trainingOutcomes(b, x.from, x.to, today).map((o) => o.outcome)
  if (b.occurrences.length) out.push(judge('training', 'Planned sessions logged', w, t(w.cur), t(w.prev), s))

  // Check-ins are weekly, so 14 days holds too few. Compare the last 4 due weeks with the 4 before, by due
  // date plus a grace period. Approved skips and weeks before the client joined are not opportunities.
  const deadline = checkinDeadline(b.client.checkin_day)
  const lastDue = (() => { let wk = addDays(weekStart(today), -7); while (deadline(wk) >= today) wk = addDays(wk, -7); return wk })()
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(lastDue, -7 * (7 - i)))
  const ck = (wks: string[]) => wks.filter((wk) => wk >= b.client.joined && !b.skips.some((k) => k.week === wk && k.status === 'approved')).map((wk): Outcome => {
    const c = b.checkins.find((x) => x.week === wk)
    return c && c.submitted_at.slice(0, 10) <= deadline(wk) ? 'done' : 'not_logged'
  })
  const cw = { cur: { from: weeks[4]!, to: addDays(weeks[7]!, 6) }, prev: { from: weeks[0]!, to: addDays(weeks[3]!, 6) } }
  out.push(judge('checkins', 'Check-ins on time', cw, ck(weeks.slice(4)), ck(weeks.slice(0, 4)), s))

  // Daily habits: a day counts when the entry meets the habit's rule. Paused days and days outside the assignment
  // are not opportunities. Weekly-count habits are left to the habits page.
  const daily = b.habits.filter((h) => h.per_week === null)
  if (daily.length) {
    const hab = (x: Window) => {
      const o: Outcome[] = []
      for (const h of daily) for (let d = x.from; d <= x.to; d = addDays(d, 1)) {
        if (d < h.from || (h.to && d > h.to) || d < b.client.joined) continue
        if (h.pauses.some((p) => d >= p.from && (!p.to || d <= p.to))) continue
        const e = h.entries.find((z) => z.date === d)
        const met = e !== undefined && (h.min === null || e.value >= h.min) && (h.max === null || e.value <= h.max) && (h.min !== null || h.max !== null || e.value > 0)
        o.push(met ? 'done' : 'not_logged')
      }
      return o
    }
    out.push(judge('habits', 'Daily habits met', w, hab(w.cur), hab(w.prev), s))
  }

  // Logging: days with any entry (a measurement, a workout or a habit). A wearable that is failing to sync makes
  // the gap unknown rather than a confirmed lapse.
  const failing = b.devices.some((d) => d.status === 'sync_failed' || (d.failures ?? 0) > 0)
  const days = new Set([...b.observations.map((o) => o.date), ...b.workouts.map((x) => x.date), ...b.habits.flatMap((h) => h.entries.map((e) => e.date))])
  const lg = (x: Window) => { const o: Outcome[] = []; for (let d = x.from; d <= x.to; d = addDays(d, 1)) if (d >= b.client.joined) o.push(days.has(d) ? 'done' : failing ? 'unknown' : 'not_logged'); return o }
  out.push(judge('logging', 'Days with anything logged', w, lg(w.cur), lg(w.prev), s, failing ? 'A connected device is failing to sync, so missing days may not be real gaps.' : null))

  // Steps target attainment: days with a steps entry that met the target in force that day. Days without an
  // entry are coverage gaps, not misses.
  const stepT = b.targets.filter((x) => x.key === 'steps')
  if (stepT.length) {
    const st = (x: Window) => {
      const o: Outcome[] = []
      for (const ob of b.observations.filter((z) => z.key === 'steps' && inRange(z.date, x.from, x.to))) {
        const tg = stepT.find((z) => z.from <= ob.date && (!z.to || z.to >= ob.date))
        if (tg) o.push(ob.value >= tg.target ? 'done' : 'not_logged')
      }
      return o
    }
    out.push(judge('steps_target', 'Steps target met', w, st(w.cur), st(w.prev), s))
  }
  return out
}

export function measureText(m: Measure): string {
  if (!m.cur || !m.prev || (!m.cur.den && !m.prev.den)) return `${m.label}: nothing planned or recorded in either period`
  const change = m.dropPts === null ? '' : m.dropPts > 0 ? `, down ${m.dropPts} percentage points` : m.dropPts < 0 ? `, up ${-m.dropPts} percentage points` : ', no change'
  return `${m.label}: ${m.prev.num}/${m.prev.den} (${fmtPct(m.prevPct)}) to ${m.cur.num}/${m.cur.den} (${fmtPct(m.curPct)})${change}`
}

// ---------- D. plateau ----------
export type Exposure = { date: string; workout: string; kg: number; reps: number; effort: number | null; maintenance: boolean }
export type PlateauResult = {
  exercise: string; name: string; repRange: string; status: 'plateau' | 'progressing' | 'insufficient' | 'maintenance'
  reason: string; exposures: Exposure[]; early: Exposure | null; late: Exposure | null
}
const MAINT = /\b(deload|maintenance|maintain|taper)\b/i
const PROGRESS_GOALS = new Set(['build_muscle', 'get_stronger', 'event_prep'])
const best = (sets: LoggedSetRow[]) => [...sets].sort((a, b) => b.kg - a.kg || b.reps - a.reps)[0]
// The better of two exposures; on a tie the later one, so dates point at the most recent evidence.
const better = (a: Exposure, b: Exposure) => (b.kg > a.kg || (b.kg === a.kg && b.reps >= a.reps) ? b : a)

// Comparable exposures: the same exercise (not a substitute), logged against the same prescribed rep range and
// effort, working sets only (no warm-ups, no empty sets). Deload or maintenance sessions are marked and set aside.
// On a scheduled programme each workout is matched to its own week's numbers, and a reset week is a planned deload.
export function plateaus(b: Bundle, s: RuleSettings): PlateauResult[] {
  const onWeek = (w: { version_id: string; session: string; date: string }) => {
    const days = (b.programme_days ?? []).filter((d) => d.version_id === w.version_id)
    const a = b.assignments.filter((x) => x.version_id === w.version_id && x.from <= w.date && (!x.to || x.to >= w.date)).at(-1)
    if (!days.length || !a) return null
    const { week } = weekOn(a.from, w.date, Math.max(...days.map((d) => d.week)))
    return { n: rxNumber(days, w.session, week), reset: days.find((d) => d.week === week)?.phase === 'reset' }
  }
  const sess = new Map(b.sessions.map((x) => [x.id, x]))
  const prog = new Map(b.assignments.map((a) => [a.version_id, a.programme]))
  const names = new Map(b.exercises.map((e) => [e.id, e.name]))
  const groups = new Map<string, { exercise: string; repRange: string; progression: boolean; exps: Exposure[] }>()
  for (const w of [...b.workouts].sort((x, y) => x.date.localeCompare(y.date) || x.completed_at.localeCompare(y.completed_at))) {
    const ps = sess.get(w.session)
    if (!ps) continue
    const wk = onWeek(w)
    const maintenance = wk?.reset || MAINT.test(ps.name) || MAINT.test(prog.get(w.version_id) ?? '')
    const byEx = new Map<string, LoggedSetRow[]>()
    for (const st of w.sets) {
      if (st.warmup || st.reps <= 0 || st.substitute_for) continue
      byEx.set(st.exercise, [...(byEx.get(st.exercise) ?? []), st])
    }
    for (const [ex, sets] of byEx) {
      const usual = ps.exercises.find((x) => x.exercise === ex)
      const own = wk ? b.weekly_rx?.find((x) => x.session === ps.id && x.exercise === ex)?.rx[wk.n - 1] : undefined
      const rx = usual && own ? { ...usual, rep_low: own.low, rep_high: own.high, effort: own.effort } : usual
      if (!rx) continue // not prescribed in this session, so nothing to match it against
      const key = `${ex}|${rx.rep_low}-${rx.rep_high}|${rx.effort_kind ?? ''}${rx.effort ?? ''}`
      const g = groups.get(key) ?? { exercise: ex, repRange: rx.rep_low === rx.rep_high ? `${rx.rep_low}` : `${rx.rep_low}–${rx.rep_high}`,
        progression: PROGRESS_GOALS.has(b.client.goal) || rx.rep_low < rx.rep_high, exps: [] }
      const top = best(sets)!
      g.exps.push({ date: w.date, workout: w.id, kg: top.kg, reps: top.reps, effort: rx.effort, maintenance })
      groups.set(key, g)
    }
  }
  const out: PlateauResult[] = []
  for (const g of groups.values()) {
    const name = names.get(g.exercise) ?? 'Exercise'
    const base = { exercise: g.exercise, name, repRange: g.repRange, exposures: g.exps }
    const latest2 = g.exps.slice(-2)
    if (latest2.some((e) => e.maintenance)) { out.push({ ...base, status: 'maintenance', reason: 'The latest sessions are a planned deload or maintenance block.', early: null, late: null }); continue }
    const exps = g.exps.filter((e) => !e.maintenance)
    if (!g.progression) { out.push({ ...base, status: 'insufficient', reason: 'No progression objective for this exercise.', early: null, late: null }); continue }
    if (exps.length < s.plateau_min_exposures) { out.push({ ...base, exposures: exps, status: 'insufficient', reason: `Insufficient comparable data: ${exps.length} comparable session${exps.length === 1 ? '' : 's'}, ${s.plateau_min_exposures} needed.`, early: null, late: null }); continue }
    const span = dayCount(exps[0]!.date, exps[exps.length - 1]!.date) - 1
    if (span < s.plateau_min_days) { out.push({ ...base, exposures: exps, status: 'insufficient', reason: `Insufficient comparable data: the sessions span ${span} days, ${s.plateau_min_days} needed.`, early: null, late: null }); continue }
    const early = exps[0]!.kg > exps[1]!.kg || (exps[0]!.kg === exps[1]!.kg && exps[0]!.reps >= exps[1]!.reps) ? exps[0]! : exps[1]!, late = better(exps[exps.length - 2]!, exps[exps.length - 1]!)
    const loadUp = late.kg > early.kg && late.reps >= early.reps
    const repsUp = late.kg >= early.kg && late.reps > early.reps
    if (loadUp || repsUp) { out.push({ ...base, exposures: exps, status: 'progressing', reason: loadUp ? 'Load rose at the same or more reps.' : 'Reps rose at the same or more load.', early, late }); continue }
    const conflict = (late.kg > early.kg && late.reps < early.reps) || (late.kg < early.kg && late.reps > early.reps)
    if (conflict) { out.push({ ...base, exposures: exps, status: 'insufficient', reason: 'Insufficient comparable data: load and reps moved in opposite directions.', early, late }); continue }
    out.push({ ...base, exposures: exps, status: 'plateau', reason: `Possible plateau: best working set ${early.kg} kg × ${early.reps} (${short(early.date)}) and ${late.kg} kg × ${late.reps} (${short(late.date)}) over ${exps.length} comparable sessions in ${span} days.`, early, late })
  }
  return out.sort((a, b) => (a.status === 'plateau' ? 0 : 1) - (b.status === 'plateau' ? 0 : 1) || a.name.localeCompare(b.name))
}

// ---------- F. engagement ----------
export type SignalOut = { kind: 'adherence' | 'plateau' | 'engagement' | 'concern'; key: string; title: string; detail: string; side: 'client' | 'coach'; observed_on: string; evidence: { label: string; href: string }[] }

const CONCERN = /\b(pain|painful|injur\w*|niggle|hurt\w*|sore(ness)?|ache|dizz\w*|faint\w*|chest)\b/i
const NO = /^(no|none|nope|not at all|0)$/i
// A check-in answer that raises pain, injury or a similar concern: shown for human review, never acted on.
export function concerns(b: Bundle): { checkin: string; week: string; prompt: string; answer: string }[] {
  const out: { checkin: string; week: string; prompt: string; answer: string }[] = []
  for (const c of b.checkins) for (const a of c.answers) {
    const q = b.questions.find((x) => x.q === a.q)
    if (!q || !CONCERN.test(q.prompt)) continue
    const val = a.num !== null ? String(a.num) : a.options?.join(', ') ?? a.option ?? ''
    const raised = q.kind === 'yesno' ? /^(yes|y|true)$/i.test(val) : a.num !== null ? (q.kind === 'scale5' ? a.num >= 3 : q.kind === 'scale10' ? a.num >= 5 : a.num > 0) : !!val && !NO.test(val)
    if (raised) out.push({ checkin: c.id, week: c.week, prompt: q.prompt, answer: val })
  }
  return out
}

export function engagement(b: Bundle, s: RuleSettings, hrefs: Hrefs): SignalOut[] {
  if (b.client.archived) return []
  const today = b.today, out: SignalOut[] = []
  const deadline = checkinDeadline(b.client.checkin_day)
  // Two consecutive weekly check-ins overdue (their check-in day plus the grace period), not covered by an approved skip.
  let wk = addDays(weekStart(today), -7)
  while (deadline(wk) >= today) wk = addDays(wk, -7)
  const prior = addDays(wk, -7)
  const missing = (w: string) => w >= b.client.joined && !b.checkins.some((c) => c.week === w) && !b.skips.some((k) => k.week === w && (k.status === 'approved' || k.status === 'pending'))
  if (missing(wk) && missing(prior)) {
    // The key is the first missed week of the run, so a third missed week updates the same signal.
    let first = prior
    for (let i = 0; i < 26 && missing(addDays(first, -7)); i++) first = addDays(first, -7)
    out.push({ kind: 'engagement', key: `checkins-overdue:${first}`, side: 'client', observed_on: deadline(wk),
      title: 'Two weekly check-ins overdue', detail: `Awaiting client: no check-in for the weeks of ${short(prior)} and ${short(wk)} (each due on their check-in day, ${dayName(b.client.checkin_day ?? DEFAULT_DAY)}; overdue once ${short(deadline(wk))} had passed).`,
      evidence: [{ label: 'Check-ins', href: hrefs.checkins }] })
  }
  // A quiet spell: no activity at all for quietDays complete days while at least two things were due.
  const n = s.quiet_days
  const from = addDays(today, -n), to = addDays(today, -1)
  const onboarding = b.client.joined > addDays(today, -14)
  const activity = [...b.observations.map((o) => o.date), ...b.workouts.map((w) => w.date), ...b.habits.flatMap((h) => h.entries.map((e) => e.date)),
    ...b.checkins.map((c) => c.submitted_at.slice(0, 10))].sort()
  const inSpell = activity.some((d) => d >= from && d <= to)
  const due = b.occurrences.filter((o) => inRange(o.date, from, to) && o.status !== 'cancelled').length + b.actions.filter((a) => inRange(a.due, from, to)).length
  const failing = b.devices.some((d) => d.status === 'sync_failed' || (d.failures ?? 0) > 0)
  if (!onboarding && !inSpell && due >= 2 && !failing) {
    const last = [...activity].reverse().find((d) => d < from) ?? null
    out.push({ kind: 'engagement', key: `quiet-since:${last ?? b.client.joined}`, side: 'client', observed_on: to,
      title: `No activity for ${n} days`, detail: `Awaiting client: nothing logged from ${short(from)} to ${short(to)} while ${due} planned session${due === 1 ? '' : 's'} or action${due === 1 ? '' : 's'} were due.${last ? ` Last activity ${short(last)}.` : ''}`,
      evidence: [{ label: 'Training', href: hrefs.training }, { label: 'Progress', href: hrefs.progress }] })
  }
  // Awaiting coach: a check-in sent and still without a reply after two days.
  const waiting = b.checkins.filter((c) => !c.reviewed_at && Date.parse(c.submitted_at) < Date.parse(today + 'T00:00:00Z') - 2 * 86400000)
  for (const c of waiting.slice(0, 1)) out.push({ kind: 'engagement', key: `awaiting-coach:${c.id}`, side: 'coach', observed_on: c.submitted_at.slice(0, 10),
    title: 'Check-in waiting for your reply', detail: `Awaiting coach: the check-in for the week of ${short(c.week)} was sent ${short(c.submitted_at.slice(0, 10))}${c.draft ? ' and has a saved draft' : ''}.`,
    evidence: [{ label: 'Open review', href: hrefs.review(c.id) }] })
  return out
}

export type Hrefs = { profile: string; training: string; progress: string; habits: string; checkins: string; calendar: string; review: (id: string) => string; programme: (id: string) => string }
export const hrefsFor = (ws: string, client: string): Hrefs => {
  const p = `/coach/${ws}/clients/${client}`
  return { profile: p, training: `${p}?tab=training`, progress: `${p}?tab=progress`, habits: `${p}?tab=habits`, checkins: `${p}?tab=checkins`,
    calendar: `/coach/${ws}/calendar?client=${client}`, review: (id) => `/coach/${ws}/review/${id}`, programme: (id) => `/coach/${ws}/programmes/${id}` }
}

// All signals for one client, ready to store: adherence drops, possible plateaus, engagement, and concerns.
export function signalsFor(b: Bundle, s: RuleSettings, hrefs: Hrefs): SignalOut[] {
  if (b.client.archived) return []
  const out: SignalOut[] = []
  for (const m of adherence(b, s)) if (m.flagged) out.push({ kind: 'adherence', key: `adherence:${m.key}`, side: 'client',
    observed_on: m.window.cur.to, title: `${m.label} down ${m.dropPts} points`, detail: `${measureText(m)}. Compares ${range(m.window.prev.from, m.window.prev.to)} with ${range(m.window.cur.from, m.window.cur.to)}.`,
    evidence: [{ label: m.key === 'training' ? 'Training' : m.key === 'habits' ? 'Habits' : m.key === 'checkins' ? 'Check-ins' : 'Progress', href: m.key === 'training' ? hrefs.training : m.key === 'habits' ? hrefs.habits : m.key === 'checkins' ? hrefs.checkins : hrefs.progress }] })
  for (const p of plateaus(b, s)) if (p.status === 'plateau') out.push({ kind: 'plateau', key: `plateau:${p.exercise}:${p.repRange}`, side: 'coach', observed_on: p.late!.date,
    title: `Possible plateau: ${p.name}`, detail: p.reason + ' This is about performance only; it says nothing about overtraining or injury.',
    evidence: [{ label: 'Training', href: `${hrefs.training}#ai-plateau` }] })
  out.push(...engagement(b, s, hrefs))
  for (const c of concerns(b).filter((x) => x.week >= addDays(b.today, -21)).slice(-1)) out.push({ kind: 'concern', key: `concern:${c.checkin}`, side: 'coach', observed_on: c.week,
    title: 'Check-in mentions pain or injury', detail: `“${c.prompt}”: ${c.answer} (week of ${short(c.week)}). For your review; no training or nutrition change is suggested automatically.`,
    evidence: [{ label: 'Open check-in', href: hrefs.review(c.checkin) }] })
  return out
}
