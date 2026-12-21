import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localDate } from '../domain/dates.ts'
import { summarise, lastClosedWeek, weekSoFar, draftFacts, draftReply, programmeReview, trimWords } from './compose.ts'
import { hrefsFor, DEFAULT_RULES as S } from './rules.ts'
import { verifySummary, verifyDraft, unsupportedNumbers, allowedNumbers } from './verify.ts'
import { parseQuestion, resolveClient, runTrainingBelow, runAwaitingFeedback, runProgrammesEnding, runWeeklyCompare, runExerciseProgress, QUERY } from './ask.ts'
import { parseJsonObject } from './provider.ts'
import { emptyBundle, workout, occ, daysFrom, SQ } from './fixtures.ts'

const H = hrefsFor('ws', 'c1')
const today = '2026-12-21'
const week = lastClosedWeek(today) // 14 to 20 Dec

function weekBundle(extra: Partial<Parameters<typeof emptyBundle>[1]> = {}) {
  return emptyBundle(today, {
    occurrences: ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14', '2026-12-16', '2026-12-18'].map((d) => occ(d)),
    workouts: ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14', '2026-12-16'].map((d) => workout(d, 's1', [{ ex: SQ, kg: 80, reps: 8 }])),
    phases: [{ goal: 'gain', from: '2026-11-01', to: null, rate: null }],
    observations: [...daysFrom('2026-12-07', 14).map((d, i) => ({ key: 'weight', date: d, value: 80 - i * 0.1 })), ...daysFrom('2026-12-14', 6).map((d) => ({ key: 'steps', date: d, value: 9000 })),
      { key: 'sleep_hours', date: '2026-12-15', value: 6 }],
    targets: [{ key: 'steps', target: 8000, from: '2026-11-01', to: null }],
    ...extra,
  })
}

test('the closed period is last Monday to Sunday; the week so far stops at yesterday', () => {
  assert.deepEqual(week, { start: '2026-12-14', end: '2026-12-20', soFar: false })
  assert.deepEqual(weekSoFar('2026-12-23'), { start: '2026-12-21', end: '2026-12-22', soFar: true })
  assert.equal(weekSoFar('2026-12-21'), null)
})

test('daylight saving: the local date, not UTC, decides which week has closed', () => {
  // 00:30 on Monday 30 March 2026 in London is 23:30 UTC on Sunday 29 March (clocks went forward).
  const t = localDate(new Date('2026-03-29T23:30:00Z'), 'Europe/London')
  assert.equal(t, '2026-03-30')
  assert.deepEqual(lastClosedWeek(t), { start: '2026-03-23', end: '2026-03-29', soFar: false })
  // Before the change, 23:30 UTC on Sunday 22 March is still Sunday in London.
  assert.equal(lastClosedWeek(localDate(new Date('2026-03-22T23:30:00Z'), 'Europe/London')).start, '2026-03-09')
})

test('a weekly summary has a date range, a win, a change, a question and a follow-up, within the word limit', () => {
  const s = summarise(weekBundle(), week, S, H)
  const lines = s.body.split('\n')
  assert.equal(lines[0], 'Week: 14 Dec to 20 Dec.')
  assert.ok(lines.some((l) => l.startsWith('Win: ')))
  assert.ok(lines.some((l) => l.startsWith('Ask: ')))
  assert.ok(lines.some((l) => l.startsWith('Next: ')))
  assert.ok(s.body.split(/\s+/).length <= 120)
  // Training is 2 of 3 this week against 3 of 3 the week before.
  assert.match(s.facts.find((f) => f.id === 'training')!.text, /Logged 2 of 3 planned sessions \(67%\), against 3 of 3 \(100%\) the period before/)
  // Weight is falling in a gain phase: that is a change to look at, not a win.
  const w = s.facts.find((f) => f.id === 'weight')!
  assert.equal(w.tone, 'change')
  assert.match(w.text, /Not moving in the direction of the gain phase/)
  // Sparse sleep is disclosed, not averaged.
  assert.match(s.facts.find((f) => f.id === 'sleep_hours')!.text, /only 1 of 7 days recorded, too few to average/)
  assert.match(s.coverage, /^Based on /)
  for (const f of s.facts) assert.ok(f.href.startsWith('/coach/ws/'))
})

test('a late check-in or an amended programme changes the input hash, so the stored summary is marked out of date', () => {
  const a = summarise(weekBundle(), week, S, H)
  const late = summarise(weekBundle({ checkins: [{ id: 'k1', week: '2026-12-14', submitted_at: '2026-12-22T09:00:00Z', reviewed_at: null, draft: false, answers: [] }] }), week, S, H)
  assert.notEqual(a.hash, late.hash)
  const amended = summarise(weekBundle({ occurrences: ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14', '2026-12-16'].map((d) => occ(d)) }), week, S, H)
  assert.notEqual(a.hash, amended.hash)
  assert.equal(summarise(weekBundle(), week, S, H).hash, a.hash, 'same records, same hash: a retried job changes nothing')
  assert.notEqual(summarise(weekBundle(), week, { ...S, rule_version: 2 }, H).hash, a.hash)
})

test('a loss phase losing faster than planned is a change, not a win', () => {
  const b = weekBundle({ phases: [{ goal: 'lose', from: '2026-11-01', to: null, rate: 0.5 }],
    observations: [...daysFrom('2026-12-07', 7).map((d) => ({ key: 'weight', date: d, value: 90 })), ...daysFrom('2026-12-14', 7).map((d) => ({ key: 'weight', date: d, value: 88 }))] })
  const w = summarise(b, week, S, H).facts.find((f) => f.id === 'weight')!
  assert.equal(w.tone, 'change')
  assert.match(w.text, /Faster than the planned 0.5% a week/)
})

test('trimWords keeps whole lines and marks a cut', () => {
  assert.equal(trimWords('a b c\nd e f g h', 6), 'a b c\nd e f…')
})

test('a reply draft acknowledges, suggests one step and asks one question; styles differ', () => {
  const b = weekBundle({ questions: [{ q: 'energy', prompt: 'Energy this week?', kind: 'scale5' }],
    checkins: [{ id: 'k1', week: '2026-12-14', submitted_at: '2026-12-20T09:00:00Z', reviewed_at: null, draft: false, answers: [{ q: 'energy', option: null, options: null, num: 2 }] }] })
  const d = draftFacts(b, 'k1', 'Sam', H)!
  const base = draftReply(d, 'balanced')
  assert.match(base, /^Hi Sam, thanks for your check-in\./)
  assert.match(base, /You scored “Energy this week” 2 out of 5: what do you think is behind that\?$/)
  assert.notEqual(draftReply(d, 'short'), base)
  assert.ok(draftReply(d, 'short').length < base.length)
  assert.match(draftReply(d, 'warm'), /I’m here if you need anything\./)
  // Every number in each draft comes from the facts.
  for (const st of ['balanced', 'short', 'warm', 'direct'] as const) assert.deepEqual(unsupportedNumbers(draftReply(d, st), allowedNumbers(d.facts, [2, 5])), [])
})

test('a draft for a check-in that mentions pain proposes no training change', () => {
  const b = weekBundle({ questions: [{ q: 'pain', prompt: 'Any pain or injury?', kind: 'yesno' }],
    checkins: [{ id: 'k1', week: '2026-12-14', submitted_at: '2026-12-20T09:00:00Z', reviewed_at: null, draft: false, answers: [{ q: 'pain', option: 'yes', options: null, num: null }] }] })
  const t = draftReply(draftFacts(b, 'k1', 'Sam', H)!, 'balanced')
  assert.match(t, /Before we change anything in your training/)
  assert.doesNotMatch(t, /aim to get all/)
})

test('programme review: the same Friday session missed twice asks about availability first, at most three suggestions', () => {
  const fridays = ['2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18']
  const b = emptyBundle(today, { occurrences: fridays.map((d) => occ(d, 's2')), workouts: [workout('2026-11-27', 's2', []), workout('2026-12-04', 's2', [])],
    assignments: [{ id: 'a1', version_id: 'v1', programme_id: 'p1', programme: 'Strength block', from: '2026-09-01', to: '2026-12-30' }] })
  const s = programmeReview(b, S, H)
  assert.ok(s.length <= 3)
  const m = s.find((x) => x.id === 'missed-day')!
  assert.equal(m.observed, 'Upper A on Friday was not logged on 11 Dec and 18 Dec.')
  assert.match(m.check, /^Ask whether Friday still works/)
  assert.equal(m.question, true)
  assert.ok(s.some((x) => x.id === 'ending' && x.href === '/coach/ws/programmes/p1'))
})

// Provider output checks (acceptance 6).
test('model output with an unsupported figure, an unknown fact or a bad shape is rejected', () => {
  const s = summarise(weekBundle(), week, S, H)
  const good = { win: 'Steps averaged 9,000 over 6 of 7 days.', change: 'Logged 2 of 3 planned sessions.', question: 'What got in the way?', follow_up: 'Check the planned days.', cites: ['steps', 'training'] }
  assert.equal(verifySummary(good, s.facts, 120).ok, true)
  assert.deepEqual(verifySummary({ ...good, win: 'Steps averaged 12,500.' }, s.facts, 120), { ok: false, reason: 'unsupported_number' })
  assert.deepEqual(verifySummary({ ...good, cites: ['made_up'] }, s.facts, 120), { ok: false, reason: 'unknown_fact' })
  assert.deepEqual(verifySummary({ win: 'x' }, s.facts, 120), { ok: false, reason: 'malformed' })
  assert.deepEqual(verifySummary(parseJsonObject('not json at all'), s.facts, 120), { ok: false, reason: 'malformed' })
  assert.deepEqual(verifyDraft({ reply: 'Hi [name], this looks like overtraining, take a week off.' }, s.facts), { ok: false, reason: 'unsafe' })
  assert.deepEqual(parseJsonObject('```json\n{"reply":"ok"}\n```'), { reply: 'ok' })
})

// Questions (G).
const roster = [{ id: 'a', name: 'Avery Stone' }, { id: 'b', name: 'Blake Hart' }, { id: 'c', name: 'Avery Lin' }]

test('the five example questions map to allowlisted queries', () => {
  const sc = { client: null, roster }
  assert.deepEqual(parseQuestion('Which of my clients completed fewer than 70% of their scheduled workouts in the last 14 days?', sc), { ok: true, q: { query: 'training_below', percent: 70, days: 14 } })
  assert.deepEqual(parseQuestion('Which clients submitted a check-in but still need my feedback?', sc), { ok: true, q: { query: 'awaiting_feedback' } })
  const one = { client: 'b', roster }
  assert.deepEqual(parseQuestion("Compare this client's weekly average weight, steps and sleep across the last four complete weeks.", one), { ok: true, q: { query: 'weekly_compare', client: 'b', metrics: ['weight', 'steps', 'sleep_hours'], weeks: 4 } })
  assert.deepEqual(parseQuestion("Has this client's bench press progressed over the last six comparable sessions?", { ...one, exercises: ['Bench press'] }), { ok: true, q: { query: 'exercise_progress', client: 'b', exercise: 'Bench press', sessions: 6 } })
  assert.deepEqual(parseQuestion('Which programmes finish in the next 10 days?', sc), { ok: true, q: { query: 'programmes_ending', days: 10 } })
  for (const r of [{ query: 'training_below', percent: 70, days: 14 }, { query: 'awaiting_feedback' }]) assert.ok(QUERY.safeParse(r).success)
  assert.equal(QUERY.safeParse({ query: 'run_sql', sql: 'select * from client_profiles' }).success, false)
})

test('ambiguous names ask for clarification; unsupported questions say what is missing', () => {
  assert.deepEqual(resolveClient("How is Avery's adherence?", roster), { ambiguous: ['a', 'c'] })
  assert.deepEqual(resolveClient('How is Avery Lin doing?', roster), { id: 'c' })
  const p = parseQuestion("Is Avery's adherence slipping?", { client: null, roster })
  assert.deepEqual(p, { ok: false, kind: 'clarify', options: ['a', 'c'] })
  const u = parseQuestion('What did Blake eat on Tuesday?', { client: null, roster })
  assert.equal(u.ok, false)
  assert.match((u as { missing: string }).missing, /Nutrition, messages and photos are not searchable yet/)
})

test('roster answers give the window, the denominator, caveats and links; totals reconcile with the list', () => {
  const r = { today, clients: [
    { id: 'a', name: 'Avery Stone', archived: false, joined: '2026-09-01', planned: daysFrom('2026-12-07', 4, 3).map((d) => ({ session: 's1', date: d, planned: d })), workouts: [{ session: 's1', date: '2026-12-07' }], waiting: { id: 'k1', week: '2026-12-14', submitted_at: '2026-12-20T10:00:00Z' }, programme: { name: 'Block', from: '2026-11-01', to: '2026-12-28' } },
    { id: 'b', name: 'Blake Hart', archived: false, joined: '2026-09-01', planned: daysFrom('2026-12-07', 4, 3).map((d) => ({ session: 's1', date: d, planned: d })), workouts: daysFrom('2026-12-07', 4, 3).map((d) => ({ session: 's1', date: d })), waiting: null, programme: { name: 'Block', from: '2026-11-01', to: null } },
    { id: 'z', name: 'Zed Archived', archived: true, joined: '2026-09-01', planned: [], workouts: [], waiting: null, programme: null },
  ] }
  const t = runTrainingBelow(r, 70, 14, (id) => `/p/${id}`)
  assert.equal(t.ok, true)
  if (!t.ok) return
  assert.equal(t.answer, '1 of 2 clients with planned sessions logged fewer than 70% of them.')
  assert.deepEqual(t.rows, [{ id: 'a', name: 'Avery Stone', value: '1/4 (25%)', href: '/p/a' }])
  assert.equal(t.window, '7 Dec to 20 Dec (last 14 complete days)')
  const f = runAwaitingFeedback(r, (id) => `/r/${id}`, '/coach/ws/clients?view=feedback')
  assert.ok(f.ok && f.listCount === f.rows.length && f.rows.length === 1)
  const e = runProgrammesEnding(r, 10, (id) => `/p/${id}`)
  assert.ok(e.ok && e.rows.length === 1 && /1 current programme has no end date/.test(e.caveats[0]!))
})

test('client answers: weekly averages disclose sparse weeks; exercise progress compares like with like', () => {
  const b = weekBundle()
  const w = runWeeklyCompare(b, ['weight', 'sleep_hours'], 4, H)
  assert.ok(w.ok)
  if (w.ok) { assert.equal(w.rows.length, 2); assert.ok(w.caveats.some((c) => /Sleep: 4 of 4 weeks have fewer than 3 days/.test(c))) }
  const p = runExerciseProgress(emptyBundle(today, { workouts: ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'].map((d, i) => workout(d, 's1', [{ ex: SQ, kg: 80 + (i === 3 ? 2.5 : 0), reps: 8 }])) }), 'squat', 6, H)
  assert.ok(p.ok && /Yes: best working set went from 80 kg × 8 to 82.5 kg × 8/.test(p.answer))
})

test('a week with no records and no check-in asks about the check-in, not about scores', () => {
  const s = summarise(emptyBundle(today, {}), week, S, H)
  assert.match(s.body, /Change: No check-in for this week\./)
  assert.match(s.body, /Ask: Is anything making the weekly check-in hard to send\?/)
  assert.doesNotMatch(s.body, /lower scores/)
})

test('roster completion questions are recognised in common wordings', () => {
  const roster = [{ id: 'a', name: 'Avery Example' }]
  for (const q of ['Which clients completed fewer than 70 per cent of planned workouts in the last 14 days?', 'Which clients trained below 70% of planned sessions in the last 14 days?', 'Who is under 70% of sessions over the past two weeks... last 14 days'])
    assert.deepEqual(parseQuestion(q, { client: null, roster }), { ok: true, q: { query: 'training_below', percent: 70, days: 14 } }, q)
})
