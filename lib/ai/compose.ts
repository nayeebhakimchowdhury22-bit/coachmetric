// Facts and plain-English text for weekly summaries (A), check-in reply drafts (C) and programme review
// suggestions (E). Everything here is deterministic: it is what the coach sees when no AI provider is
// connected, and the fallback whenever a model's output fails verification.
import { addDays, weekStart } from '../domain/dates.ts'
import { fromKg, weightUnit } from '../domain/units.ts'
import { personalRecords, type Workout } from '../app/training.ts'
import { fingerprint, type Bundle } from './bundle.ts'
import { concerns, plateaus, range, short, trainingOutcomes, adherence, type Fact, type Hrefs, type RuleSettings, type PlateauResult, type Measure } from './rules.ts'

const r1 = (n: number) => Math.round(n * 10) / 10
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const plural = (n: number, w: string, p = `${w}s`) => `${n} ${n === 1 ? w : p}`
const days = (from: string, to: string) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1
const enabled = (b: Bundle, k: string) => { const m = b.metrics.find((x) => x.key === k); return m ? m.enabled : k !== 'weight' }

export type Period = { start: string; end: string; soFar: boolean }
// The period that has just closed: the previous Monday to Sunday in the workspace's time zone. "Week so far"
// runs from this Monday to yesterday (today is not complete).
export function lastClosedWeek(today: string): Period { const s = addDays(weekStart(today), -7); return { start: s, end: addDays(s, 6), soFar: false } }
export function weekSoFar(today: string): Period | null { const s = weekStart(today); return today > s ? { start: s, end: addDays(today, -1), soFar: true } : null }

const toWorkouts = (b: Bundle): Workout[] => b.workouts.map((w) => ({ id: w.id, session_id: w.session, local_date: w.date, started_at: null, completed_at: w.completed_at,
  sets: w.sets.map((s) => ({ exercise_id: s.exercise, set_number: s.n, kg: s.kg, reps: s.reps, warmup: s.warmup, substitute_for: s.substitute_for })) }))

// ---------- A. weekly summary ----------
export function periodFacts(b: Bundle, p: Period, h: Hrefs): Fact[] {
  const facts: Fact[] = []
  const len = days(p.start, p.end)
  const prev = { start: addDays(p.start, -7), end: addDays(p.start, -7 + len - 1) }
  const per = range(p.start, p.end), perPrev = range(prev.start, prev.end)
  const u = b.client.units, wu = weightUnit(u)

  // Training against the plan.
  const tc = trainingOutcomes(b, p.start, p.end, b.today), tp = trainingOutcomes(b, prev.start, prev.end, b.today)
  const done = tc.filter((o) => o.outcome === 'done').length, den = tc.filter((o) => o.outcome !== 'pending' && o.outcome !== 'unknown').length
  const pdone = tp.filter((o) => o.outcome === 'done').length, pden = tp.filter((o) => o.outcome !== 'pending' && o.outcome !== 'unknown').length
  const extra = b.workouts.filter((w) => w.date >= p.start && w.date <= p.end).length - done
  if (den || pden) {
    const pct = den ? Math.round((done / den) * 100) : null, ppct = pden ? Math.round((pdone / pden) * 100) : null
    const pending = tc.filter((o) => o.outcome === 'pending').length
    facts.push({ id: 'training', metric: 'Planned sessions logged', unit: 'sessions', period: per, href: h.training,
      text: `Logged ${done} of ${den} planned session${den === 1 ? '' : 's'}${pct !== null ? ` (${pct}%)` : ''}${pden ? `, against ${pdone} of ${pden} (${ppct}%) the period before` : ''}${pending ? `; ${pending} still within the logging grace period` : ''}.`,
      values: [done, den, ...(pct !== null ? [pct] : []), pdone, pden, ...(ppct !== null ? [ppct] : []), pending].filter((x) => x !== 0 || true),
      coverage: null, tone: den >= 2 && done === den ? 'win' : pct !== null && ppct !== null && Math.abs(pct - ppct) >= 25 ? 'change' : den && done < den ? 'gap' : 'info' })
  } else if (extra > 0) {
    facts.push({ id: 'training', metric: 'Workouts logged', unit: 'workouts', period: per, href: h.training, text: `Logged ${plural(extra, 'workout')} (no days planned on the calendar).`, values: [extra], coverage: null, tone: 'info' })
  }

  // Performance: new records in the period, by the app's existing record rule.
  const names = new Map(b.exercises.map((e) => [e.id, e.name]))
  const ws = toWorkouts(b)
  const inP = new Set(ws.filter((w) => w.local_date >= p.start && w.local_date <= p.end).map((w) => w.id))
  const prs = personalRecords(ws.filter((w) => w.local_date <= p.end), names, inP)
  if (prs.length) {
    const top = [...prs].sort((a, c) => c.kg - a.kg)[0]!
    facts.push({ id: 'records', metric: 'New records', unit: 'kg', period: per, href: h.training,
      text: `${plural(prs.length, 'new record')}, including ${top.name} ${r1(top.kg)} kg × ${top.reps} (previous best ${r1(top.previous_kg)} kg at ${top.reps} reps).`,
      values: [prs.length, r1(top.kg), top.reps, r1(top.previous_kg)], coverage: null, tone: 'win' })
  }

  // Weight, judged only against the goal of the phase in force. A loss is not progress for a gain phase, and a
  // loss faster than planned is a change to look at, not a win.
  if (enabled(b, 'weight')) {
    const w = (a: string, z: string) => b.observations.filter((o) => o.key === 'weight' && o.date >= a && o.date <= z).map((o) => o.value)
    const cur = w(p.start, p.end), pv = w(prev.start, prev.end)
    const phase = b.phases.find((x) => x.from <= p.end && (!x.to || x.to >= p.end)) ?? null
    if (cur.length >= 2 && pv.length >= 2) {
      const mc = mean(cur)!, mp = mean(pv)!
      const delta = fromKg(mc, u) - fromKg(mp, u), dPct = ((mc - mp) / mp) * 100
      const dir = delta < 0 ? 'down' : delta > 0 ? 'up' : 'unchanged'
      let tone: Fact['tone'] = 'info', judge = 'No weight phase is set, so the change is not judged.'
      if (phase?.goal === 'lose') { const fast = phase.rate !== null && -dPct > phase.rate * 2; tone = delta < 0 && !fast ? 'win' : 'change'; judge = fast ? `Faster than the planned ${phase.rate}% a week.` : delta < 0 ? 'In line with the loss phase.' : 'Not moving in the direction of the loss phase.' }
      if (phase?.goal === 'gain') { tone = delta > 0 ? 'win' : 'change'; judge = delta > 0 ? 'In line with the gain phase.' : 'Not moving in the direction of the gain phase.' }
      if (phase?.goal === 'maintain') { tone = Math.abs(dPct) <= 0.5 ? 'win' : 'change'; judge = Math.abs(dPct) <= 0.5 ? 'Steady, as the maintenance phase intends.' : 'Moving more than a maintenance phase intends.' }
      facts.push({ id: 'weight', metric: 'Average weight', unit: wu, period: per, href: h.progress,
        text: `Average weight ${fromKg(mc, u)} ${wu} from ${plural(cur.length, 'weigh-in')}, ${dir}${delta ? ` ${Math.abs(r1(delta))} ${wu}` : ''} on ${perPrev} (${plural(pv.length, 'weigh-in')}). ${judge}`,
        values: [fromKg(mc, u), cur.length, Math.abs(r1(delta)), pv.length, ...(phase?.rate ? [phase.rate] : [])], coverage: `${cur.length} of ${len} days`, tone })
    } else if (cur.length || pv.length) {
      facts.push({ id: 'weight', metric: 'Average weight', unit: wu, period: per, href: h.progress, text: `Too few weigh-ins to compare (${cur.length} this period, ${pv.length} the period before; 2 each needed).`,
        values: [cur.length, pv.length, 2], coverage: `${cur.length} of ${len} days`, tone: 'gap' })
    }
  }

  // Steps and sleep: averages over the days that have an entry, with coverage, against the target in force.
  for (const [k, label, unit] of [['steps', 'Steps', 'steps'], ['sleep_hours', 'Sleep', 'h']] as const) {
    if (!enabled(b, k)) continue
    const v = (a: string, z: string) => b.observations.filter((o) => o.key === k && o.date >= a && o.date <= z).map((o) => o.value)
    const cur = v(p.start, p.end), pv = v(prev.start, prev.end)
    if (!cur.length && !pv.length) continue
    const fmt = (n: number) => (k === 'steps' ? Math.round(n) : r1(n))
    const tg = b.targets.find((t) => t.key === k && t.from <= p.end && (!t.to || t.to >= p.end))
    if (cur.length < 3) {
      facts.push({ id: k, metric: label, unit, period: per, href: h.progress, text: `${label}: only ${cur.length} of ${len} days recorded, too few to average.`, values: [cur.length, len], coverage: `${cur.length} of ${len} days`, tone: 'gap' })
      continue
    }
    const mc = fmt(mean(cur)!), mp = pv.length >= 3 ? fmt(mean(pv)!) : null
    const met = tg ? b.observations.filter((o) => o.key === k && o.date >= p.start && o.date <= p.end && o.value >= tg.target).length : null
    const show = (n: number) => (k === 'steps' ? n.toLocaleString('en-GB') : `${n} h`)
    facts.push({ id: k, metric: label, unit, period: per, href: h.progress,
      text: `${label} averaged ${show(mc)} over ${cur.length} of ${len} days${mp !== null ? `, against ${show(mp)} the period before` : ''}${tg ? `; target ${show(fmt(tg.target))} met on ${met} day${met === 1 ? '' : 's'}` : ''}.`,
      values: [mc, cur.length, len, ...(mp !== null ? [mp] : []), ...(tg ? [fmt(tg.target), met!] : [])], coverage: `${cur.length} of ${len} days`,
      tone: tg && met !== null && met >= Math.ceil(cur.length * 0.7) ? 'win' : mp !== null && Math.abs(mc - mp) / Math.max(mp, 1) >= 0.2 ? 'change' : tg ? 'gap' : 'info' })
  }

  // Daily habits.
  const daily = b.habits.filter((x) => x.per_week === null)
  if (daily.length) {
    let n = 0, met = 0
    for (const hb of daily) for (let d = p.start; d <= p.end; d = addDays(d, 1)) {
      if (d < hb.from || (hb.to && d > hb.to) || hb.pauses.some((x) => d >= x.from && (!x.to || d <= x.to))) continue
      n++
      const e = hb.entries.find((z) => z.date === d)
      if (e && (hb.min === null || e.value >= hb.min) && (hb.max === null || e.value <= hb.max) && (hb.min !== null || hb.max !== null || e.value > 0)) met++
    }
    if (n) { const pc = Math.round((met / n) * 100); facts.push({ id: 'habits', metric: 'Daily habits met', unit: 'days', period: per, href: h.habits, text: `Daily habits met on ${met} of ${n} habit-days (${pc}%).`, values: [met, n, pc], coverage: null, tone: pc >= 80 ? 'win' : pc < 50 ? 'gap' : 'info' }) }
  }

  // The check-in for the period's week, with its numeric answers (bounded choices only, never free text).
  const ck = b.checkins.find((c) => c.week === weekStart(p.start))
  if (ck) {
    const nums = ck.answers.filter((a) => a.num !== null).map((a) => ({ q: b.questions.find((x) => x.q === a.q), v: a.num! })).filter((x) => x.q && (x.q.kind === 'scale5' || x.q.kind === 'scale10'))
    const low = nums.filter((x) => (x.q!.kind === 'scale5' ? x.v <= 2 : x.v <= 4))
    facts.push({ id: 'checkin', metric: 'Check-in', unit: 'answers', period: `week of ${short(ck.week)}`, href: h.review(ck.id),
      text: `Check-in sent ${short(ck.submitted_at.slice(0, 10))}${nums.length ? `: ${nums.slice(0, 3).map((x) => `${x.q!.prompt.replace(/\?$/, '')} ${x.v}/${x.q!.kind === 'scale5' ? 5 : 10}`).join('; ')}` : ''}.`,
      values: nums.slice(0, 3).flatMap((x) => [x.v, x.q!.kind === 'scale5' ? 5 : 10]), coverage: null, tone: low.length ? 'change' : 'info' })
  } else if (!p.soFar && p.start >= b.client.joined) {
    const skip = b.skips.find((k) => k.week === weekStart(p.start) && k.status === 'approved')
    facts.push({ id: 'checkin', metric: 'Check-in', unit: 'check-ins', period: per, href: h.checkins, text: skip ? 'No check-in: the week was skipped with your approval.' : 'No check-in for this week.', values: [], coverage: null, tone: skip ? 'info' : 'gap' })
  }
  for (const c of concerns(b).filter((x) => x.week === weekStart(p.start))) facts.push({ id: 'concern', metric: 'Concern', unit: '', period: `week of ${short(c.week)}`, href: h.review(c.checkin),
    text: `The check-in answers “${c.prompt}” with “${c.answer}”. Review this yourself before any training or nutrition change.`, values: [], coverage: null, tone: 'concern' })
  return facts
}

export type Summary = { period: Period; label: string; facts: Fact[]; win: Fact | null; change: Fact | null; question: string; followUp: string; coverage: string; body: string; hash: string }

export function summarise(b: Bundle, p: Period, s: RuleSettings, h: Hrefs): Summary {
  const facts = periodFacts(b, p, h)
  const pick = (ids: string[], tone: Fact['tone']) => ids.map((id) => facts.find((f) => f.id === id && f.tone === tone)).find(Boolean) ?? null
  const win = pick(['records', 'training', 'weight', 'steps', 'habits', 'sleep_hours'], 'win')
  const concern = facts.find((f) => f.tone === 'concern') ?? null
  const change = concern ?? pick(['training', 'weight', 'steps', 'sleep_hours', 'checkin', 'habits'], 'change') ?? pick(['training', 'checkin', 'weight', 'steps', 'sleep_hours', 'habits'], 'gap')
  const tr = facts.find((f) => f.id === 'training')
  const noCheckin = change?.id === 'checkin' && change.tone === 'gap'
  const question = concern ? 'How is the issue raised in the check-in affecting training day to day?'
    : change?.id === 'training' || tr?.tone === 'gap' ? 'What got in the way of the sessions that were not logged?'
    : change?.id === 'weight' ? 'Has anything changed with food, routine or stress that could explain the weight trend?'
    : change?.id === 'steps' ? 'What made daily steps easier or harder this week?'
    : change?.id === 'sleep_hours' ? 'What is affecting sleep at the moment?'
    : noCheckin ? 'Is anything making the weekly check-in hard to send?'
    : change?.id === 'checkin' ? 'What is behind the lower scores in the check-in?'
    : 'What felt hardest about the week?'
  const followUp = concern ? 'Talk it through before changing training; nothing has been changed automatically.'
    : change?.id === 'training' || tr?.tone === 'gap' ? 'Check the planned days still suit them before moving any sessions.'
    : change?.id === 'steps' ? 'Agree one specific time of day for a walk.'
    : change?.id === 'weight' ? 'Look at the trend again after next week before adjusting targets.'
    : noCheckin ? 'A short message before the next check-in is due.'
    : 'Keep the plan as it is and look again after next week.'
  const label = p.soFar ? 'Week so far' : 'Week'
  const cov: string[] = []
  if (tr) cov.push(tr.values.length >= 2 ? `${tr.values[1]} planned session${tr.values[1] === 1 ? '' : 's'}` : 'workouts logged')
  for (const f of facts) if (f.coverage && f.id !== 'training') cov.push(`${f.metric.toLowerCase()} on ${f.coverage}`)
  if (facts.some((f) => f.id === 'checkin' && !f.text.startsWith('No check-in'))) cov.push('1 check-in')
  const coverage = cov.length ? `Based on ${cov.join(', ')}.` : 'No records in this period.'
  const lines = [
    `${label}: ${range(p.start, p.end)}.`,
    win ? `Win: ${win.text}` : 'Win: nothing stood out as a clear win in the records.',
    change && change !== win ? `Change: ${change.text}` : 'Change: no meaningful change against the period before.',
    `Ask: ${question}`,
    `Next: ${followUp}`,
  ]
  const body = trimWords(lines.join('\n'), s.summary_words)
  const hash = fingerprint({ rv: s.rule_version, f: facts.map((f) => [f.id, f.values, f.tone]), p })
  return { period: p, label, facts, win, change: change && change !== win ? change : null, question, followUp, coverage, body, hash }
}

export function trimWords(text: string, max: number): string {
  const lines = text.split('\n'), out: string[] = []
  let n = 0
  for (const l of lines) {
    const w = l.split(/\s+/).filter(Boolean)
    if (n + w.length <= max) { out.push(l); n += w.length; continue }
    const keep = max - n
    if (keep >= 2) out.push(w.slice(0, keep).join(' ').replace(/[,;:]$/, '') + '…')
    break
  }
  return out.join('\n')
}

// ---------- C. check-in reply draft ----------
export type Style = 'balanced' | 'warm' | 'direct' | 'short'
export type DraftFacts = { first: string; ack: Fact | null; gap: Fact | null; concern: Fact | null; lowAnswer: { prompt: string; value: number; of: number } | null; facts: Fact[] }

export function draftFacts(b: Bundle, checkinId: string, first: string, h: Hrefs): DraftFacts | null {
  const ck = b.checkins.find((c) => c.id === checkinId)
  if (!ck) return null
  const p: Period = { start: ck.week, end: addDays(ck.week, 6) < b.today ? addDays(ck.week, 6) : addDays(b.today, -1), soFar: addDays(ck.week, 6) >= b.today }
  const facts = periodFacts(b, p.end < p.start ? { ...p, end: p.start } : p, h)
  const ack = ['records', 'training', 'habits', 'steps', 'weight', 'sleep_hours'].map((id) => facts.find((f) => f.id === id && f.tone === 'win')).find(Boolean) ?? null
  const gap = ['training', 'steps', 'sleep_hours', 'habits', 'weight'].map((id) => facts.find((f) => f.id === id && (f.tone === 'gap' || f.tone === 'change'))).find(Boolean) ?? null
  const concern = facts.find((f) => f.tone === 'concern') ?? null
  const scales = ck.answers.filter((a) => a.num !== null).map((a) => ({ q: b.questions.find((x) => x.q === a.q), v: a.num! })).filter((x) => x.q && (x.q.kind === 'scale5' || x.q.kind === 'scale10'))
  const low = scales.map((x) => ({ prompt: x.q!.prompt, value: x.v, of: x.q!.kind === 'scale5' ? 5 : 10 })).filter((x) => x.value / x.of <= 0.4).sort((a, z) => a.value / a.of - z.value / z.of)[0] ?? null
  return { first, ack, gap, concern, lowAnswer: low, facts }
}

const ackLine = (d: DraftFacts) => {
  const a = d.ack
  if (!a) return 'Thanks for getting your check-in in.'
  if (a.id === 'records') return `Great work on the new best: ${a.text.replace(/^\d+ new records?, including /, '').replace(/ \(previous.*$/, '')}.`
  if (a.id === 'training') return `Well done logging ${a.values[0]} of ${a.values[1]} planned sessions this week.`
  if (a.id === 'habits') return `Nice consistency with your habits: ${a.values[0]} of ${a.values[1]} habit-days met.`
  if (a.id === 'steps') return `Good work on your steps, averaging ${Number(a.values[0]).toLocaleString('en-GB')} a day.`
  if (a.id === 'weight') return 'Your weight trend is moving in line with the plan.'
  return 'Thanks for getting your check-in in.'
}
const nextLine = (d: DraftFacts) => {
  if (d.concern) return 'Before we change anything in your training, I want to hear a bit more about it.'
  const g = d.gap
  if (!g) return 'Let’s keep the plan as it is this week.'
  if (g.id === 'training') return `This week, let’s aim to get all ${g.values[1]} planned sessions in, even if one has to be shorter.`
  if (g.id === 'steps') return 'This week, pick one set time each day for a walk.'
  if (g.id === 'sleep_hours') return 'This week, try to keep the same bedtime on most nights.'
  if (g.id === 'habits') return 'This week, focus on the one habit that feels easiest to keep.'
  return 'Let’s keep the plan as it is and look at the trend again next week.'
}
const questionLine = (d: DraftFacts) => {
  if (d.concern) return 'How is it feeling now, and is it affecting any exercises?'
  if (d.lowAnswer) return `You scored “${d.lowAnswer.prompt.replace(/\?$/, '')}” ${d.lowAnswer.value} out of ${d.lowAnswer.of}: what do you think is behind that?`
  if (d.gap?.id === 'training') return 'What got in the way of the sessions you missed?'
  return 'What felt hardest about this week?'
}

export function draftReply(d: DraftFacts, style: Style): string {
  const ack = ackLine(d), next = nextLine(d), q = questionLine(d)
  if (style === 'short') return `Hi ${d.first}, ${ack.charAt(0).toLowerCase()}${ack.slice(1)} ${q}`
  if (style === 'direct') return `${d.first}, ${ack.charAt(0).toLowerCase()}${ack.slice(1)} ${next} ${q}`
  if (style === 'warm') return `Hi ${d.first}, thanks so much for your check-in. ${ack} ${next} ${q} I’m here if you need anything.`
  return `Hi ${d.first}, thanks for your check-in. ${ack} ${next} ${q}`
}

// ---------- E. programme review suggestions ----------
export type Suggestion = { id: string; priority: number; observed: string; check: string; consider: string; assess: string; href: string; hrefLabel: string; question: boolean }
const WEEKDAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export function programmeReview(b: Bundle, s: RuleSettings, h: Hrefs, pre?: { plateaus?: PlateauResult[]; measures?: Measure[] }): Suggestion[] {
  const out: Suggestion[] = []
  const today = b.today
  const current = b.assignments.find((a) => a.from <= today && (!a.to || a.to >= today)) ?? null
  const sessName = new Map(b.sessions.map((x) => [x.id, x]))
  const c = concerns(b).filter((x) => x.week >= addDays(today, -21)).slice(-1)[0]
  if (c) out.push({ id: 'concern', priority: 0, question: true, observed: `The check-in for the week of ${short(c.week)} answers “${c.prompt}” with “${c.answer}”.`,
    check: 'Ask what they feel, when, and during which exercises.', consider: 'Any change to training is your call after that conversation; nothing is changed automatically.',
    assess: 'Ask again at the next check-in.', href: h.review(c.checkin), hrefLabel: 'Open check-in' })
  // The same session not logged on the same weekday at least twice in the last four weeks.
  const outs = trainingOutcomes(b, addDays(today, -28), addDays(today, -1), today).filter((o) => o.outcome === 'not_logged')
  const byKey = new Map<string, string[]>()
  for (const o of outs) { const k = `${o.session}|${(new Date(o.date + 'T12:00:00Z').getUTCDay() + 6) % 7}`; byKey.set(k, [...(byKey.get(k) ?? []), o.date]) }
  const rep = [...byKey.entries()].filter(([, d]) => d.length >= 2).sort((a, z) => z[1].length - a[1].length)[0]
  if (rep) {
    const [sid, wd] = rep[0].split('|'), nm = sessName.get(sid!)?.name ?? 'A session', day = WEEKDAY[Number(wd)]!
    out.push({ id: 'missed-day', priority: 1, question: true, observed: `${nm} on ${day} was not logged on ${rep[1].map(short).join(' and ')}.`,
      check: `Ask whether ${day} still works for them before changing anything.`, consider: `If ${day} no longer suits, move ${nm} to another day in the weekly plan.`,
      assess: 'Whether it is logged on the new day over the next two weeks.', href: `${h.training}#plan`, hrefLabel: 'Open weekly plan' })
  }
  const pl = (pre?.plateaus ?? plateaus(b, s)).filter((p) => p.status === 'plateau')[0]
  if (pl && current) out.push({ id: 'plateau', priority: 2, question: false, observed: pl.reason,
    check: 'Check technique, sleep and recovery, and whether the rep target is realistic for them now.',
    consider: `A small change to ${pl.name} in the programme editor, such as a different rep range or a load step.`,
    assess: `The best working set over the next three ${pl.name} sessions.`, href: h.programme(current.programme_id), hrefLabel: 'Open programme' })
  if (current?.to && current.to <= addDays(today, 14)) out.push({ id: 'ending', priority: 3, question: true, observed: `${current.programme} ends on ${short(current.to)}.`,
    check: 'Ask how they found this block and what they want from the next one.', consider: 'Preparing the next programme and assigning it to start the day after.',
    assess: 'That the next block is assigned before the end date.', href: h.programme(current.programme_id), hrefLabel: 'Open programme' })
  const tm = (pre?.measures ?? adherence(b, s)).find((m) => m.key === 'training' && m.flagged)
  if (tm && !rep) out.push({ id: 'adherence', priority: 4, question: true, observed: `Planned sessions logged fell from ${tm.prev!.num}/${tm.prev!.den} to ${tm.cur!.num}/${tm.cur!.den}.`,
    check: 'Ask what has changed in their week: work, travel, energy or motivation.', consider: 'Fewer or shorter sessions for a while, if their time has changed.',
    assess: 'Planned sessions logged over the next 14 days.', href: `${h.training}#plan`, hrefLabel: 'Open weekly plan' })
  return out.sort((a, z) => a.priority - z.priority).slice(0, 3)
}
