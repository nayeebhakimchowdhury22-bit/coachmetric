import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adherence, plateaus, signalsFor, engagement, checkinDeadline, windows, trainingOutcomes, measureText, hrefsFor, DEFAULT_RULES as S } from './rules.ts'
import { emptyBundle, workout, occ, SQ, BP } from './fixtures.ts'
import type { Bundle } from './bundle.ts'
import type { Phase } from '../app/weekly.ts'

const H = hrefsFor('ws', 'c1')
const today = '2026-12-21' // a Monday
const { cur, prev } = windows(today)

// Acceptance 2: 8/8 falls to 6/8.
function eightSessions() {
  const prevDays = ['2026-11-23', '2026-11-24', '2026-11-26', '2026-11-28', '2026-11-30', '2026-12-01', '2026-12-03', '2026-12-05']
  const curDays = ['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-12', '2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18']
  return { prevDays, curDays }
}

test('windows are the last 14 complete local days and the 14 before', () => {
  assert.deepEqual(cur, { from: '2026-12-07', to: '2026-12-20' })
  assert.deepEqual(prev, { from: '2026-11-23', to: '2026-12-06' })
})

test('training 8/8 to 6/8 reports 100% to 75%, down 25 points, and flags it', () => {
  const { prevDays, curDays } = eightSessions()
  const missed = new Set(['2026-12-15', '2026-12-17'])
  const b = emptyBundle(today, {
    occurrences: [...prevDays, ...curDays].map((d) => occ(d)),
    workouts: [...prevDays, ...curDays.filter((d) => !missed.has(d))].map((d) => workout(d, 's1', [{ ex: SQ, kg: 80, reps: 8 }])),
  })
  const t = adherence(b, S).find((m) => m.key === 'training')!
  assert.deepEqual([t.prev!.num, t.prev!.den, t.prevPct, t.cur!.num, t.cur!.den, t.curPct, t.dropPts, t.flagged], [8, 8, 100, 6, 8, 75, 25, true])
  assert.equal(measureText(t), 'Planned sessions logged: 8/8 (100%) to 6/8 (75%), down 25 percentage points')
  assert.ok(signalsFor(b, S, H).some((s) => s.key === 'adherence:training'))
})

test('the same two sessions cancelled before they fell due give 6/6 and no flag', () => {
  const { prevDays, curDays } = eightSessions()
  const missed = new Set(['2026-12-15', '2026-12-17'])
  const b = emptyBundle(today, {
    occurrences: [...prevDays.map((d) => occ(d)), ...curDays.map((d) => occ(d, 's1', missed.has(d) ? 'cancelled' : undefined))],
    workouts: [...prevDays, ...curDays.filter((d) => !missed.has(d))].map((d) => workout(d, 's1', [{ ex: SQ, kg: 80, reps: 8 }])),
  })
  const t = adherence(b, S).find((m) => m.key === 'training')!
  assert.deepEqual([t.cur!.num, t.cur!.den, t.curPct, t.flagged], [6, 6, 100, false])
})

test('unknown sync status never becomes a confirmed miss', () => {
  const { prevDays, curDays } = eightSessions()
  const unknown = new Set(['2026-12-15', '2026-12-17'])
  const b = emptyBundle(today, {
    occurrences: [...prevDays.map((d) => occ(d)), ...curDays.map((d) => occ(d, 's1', unknown.has(d) ? 'unknown' : undefined))],
    workouts: [...prevDays, ...curDays.filter((d) => !unknown.has(d))].map((d) => workout(d, 's1', [{ ex: SQ, kg: 80, reps: 8 }])),
  })
  const t = adherence(b, S).find((m) => m.key === 'training')!
  assert.equal(t.cur!.den, 6)
  assert.equal(t.cur!.unknown, 2)
  assert.equal(t.flagged, false)
})

test('a session from yesterday without a log is pending, not missed', () => {
  const b = emptyBundle(today, { occurrences: [occ('2026-12-20')], workouts: [] })
  assert.equal(trainingOutcomes(b, cur.from, cur.to, today)[0]!.outcome, 'pending')
})

test('a rescheduled session logged two days late counts once, for the nearest planned date', () => {
  const b = emptyBundle(today, { occurrences: [occ('2026-12-08'), occ('2026-12-10')], workouts: [workout('2026-12-09', 's1', [{ ex: SQ, kg: 80, reps: 8 }])] })
  const o = trainingOutcomes(b, cur.from, cur.to, today)
  assert.deepEqual(o.map((x) => x.outcome), ['done', 'not_logged'])
})

test('fewer than four opportunities in a window means no claim', () => {
  const b = emptyBundle(today, { occurrences: ['2026-11-24', '2026-11-26', '2026-12-08'].map((d) => occ(d)), workouts: [] })
  const t = adherence(b, S).find((m) => m.key === 'training')!
  assert.equal(t.flagged, false)
  assert.match(t.note!, /Fewer than 4 opportunities/)
})

test('a failing wearable makes missing days unknown, not lapses', () => {
  const b = emptyBundle(today, { devices: [{ status: 'sync_failed', last_sync: null, failures: 3 }], observations: [{ key: 'steps', date: '2026-11-25', value: 9000 }] })
  const l = adherence(b, S).find((m) => m.key === 'logging')!
  assert.equal(l.flagged, false)
  assert.match(l.note!, /failing to sync/)
})

// Acceptance 3: plateau detection.
const four = (last: { kg: number; reps: number } = { kg: 80, reps: 8 }, progName = 'Strength block') => emptyBundle(today, {
  assignments: [{ id: 'a1', version_id: 'v1', programme_id: 'p1', programme: progName, from: '2026-09-01', to: null }],
  workouts: [
    workout('2026-11-23', 's1', [{ ex: SQ, kg: 60, reps: 8, warmup: true }, { ex: SQ, kg: 80, reps: 8 }, { ex: SQ, kg: 80, reps: 7 }]),
    workout('2026-11-30', 's1', [{ ex: SQ, kg: 80, reps: 8 }]),
    workout('2026-12-07', 's1', [{ ex: SQ, kg: 80, reps: 8 }]),
    workout('2026-12-14', 's1', [{ ex: SQ, kg: last.kg, reps: last.reps }]),
  ],
})

test('four comparable 80 kg × 8 sessions over 21 days flag a possible plateau', () => {
  const p = plateaus(four(), S).find((x) => x.exercise === SQ)!
  assert.equal(p.status, 'plateau')
  assert.equal(p.exposures.length, 4)
  assert.match(p.reason, /80 kg × 8 \(23 Nov\) and 80 kg × 8 \(14 Dec\) over 4 comparable sessions in 21 days/)
  const sig = signalsFor(four(), S, H).find((s) => s.kind === 'plateau')!
  assert.match(sig.detail, /says nothing about overtraining or injury/)
})

test('80 kg × 10 at the end suppresses the plateau', () => {
  assert.equal(plateaus(four({ kg: 80, reps: 10 }), S).find((x) => x.exercise === SQ)!.status, 'progressing')
})

test('a planned maintenance block suppresses the plateau', () => {
  assert.equal(plateaus(four(undefined, 'Maintenance block'), S).find((x) => x.exercise === SQ)!.status, 'maintenance')
})

// The programme library: weekly numbers belong to their own week, and a reset week is a planned deload.
const weekly = (phases: Phase[], rx: { low: number; high: number }[], weekRx: number[]): Bundle => ({
  ...four(),
  assignments: [{ id: 'a1', version_id: 'v1', programme_id: 'p1', programme: 'Strength block', from: '2026-11-23', to: null }],
  programme_days: phases.map((phase, i) => ({ version_id: 'v1', week: i + 1, day: 1, phase, session_id: 's1', rx: weekRx[i]! })),
  weekly_rx: [{ session: 's1', exercise: SQ, rx: rx.map((r) => ({ sets: 3, rest: 120, effort: null, ...r })) }],
})

test('the same numbers four weeks running on a scheduled programme still flag a plateau', () => {
  const b = weekly(['learn', 'learn', 'build', 'build'], [{ low: 6, high: 8 }], [1, 1, 1, 1])
  assert.equal(plateaus(b, S).find((x) => x.exercise === SQ)!.status, 'plateau')
})

test('weeks with a different rep range are not compared with each other', () => {
  const b = weekly(['learn', 'learn', 'build', 'build'], [{ low: 8, high: 10 }, { low: 5, high: 8 }], [1, 1, 2, 2])
  const p = plateaus(b, S).filter((x) => x.exercise === SQ)
  assert.ok(p.length && p.every((x) => x.status === 'insufficient'))
})

test('a planned reset week is not read as a stall', () => {
  const b = weekly(['learn', 'learn', 'build', 'reset'], [{ low: 6, high: 8 }], [1, 1, 1, 1])
  assert.ok(plateaus(b, S).filter((x) => x.exercise === SQ).every((x) => x.status !== 'plateau'))
})

test('only two comparable sessions give insufficient comparable data', () => {
  const b = emptyBundle(today, { workouts: [workout('2026-11-23', 's1', [{ ex: SQ, kg: 80, reps: 8 }]), workout('2026-12-14', 's1', [{ ex: SQ, kg: 80, reps: 8 }])] })
  const p = plateaus(b, S).find((x) => x.exercise === SQ)!
  assert.equal(p.status, 'insufficient')
  assert.match(p.reason, /^Insufficient comparable data/)
})

test('warm-ups, substitutions and empty sets are not comparable work; opposite moves are insufficient', () => {
  const b = emptyBundle(today, { workouts: [
    workout('2026-11-23', 's1', [{ ex: SQ, kg: 80, reps: 8 }]), workout('2026-11-30', 's1', [{ ex: SQ, kg: 80, reps: 8 }]),
    workout('2026-12-07', 's1', [{ ex: SQ, kg: 100, reps: 8, warmup: true }, { ex: SQ, kg: 85, reps: 6 }]), workout('2026-12-14', 's1', [{ ex: SQ, kg: 85, reps: 6 }, { ex: SQ, kg: 120, reps: 0 }]),
  ] })
  const p = plateaus(b, S).find((x) => x.exercise === SQ)!
  assert.equal(p.status, 'insufficient')
  assert.match(p.reason, /opposite directions/)
  const sub = emptyBundle(today, { workouts: ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'].map((d) => workout(d, 's2', [{ ex: BP, kg: 60, reps: 8, sub: SQ }])) })
  assert.equal(plateaus(sub, S).length, 0)
})

// Engagement (F).
test('two consecutive overdue weekly check-ins raise one signal, keyed to the first missed week', () => {
  const b = emptyBundle(today, { checkins: [{ id: 'k0', week: '2026-11-23', submitted_at: '2026-11-29T10:00:00Z', reviewed_at: '2026-11-30T10:00:00Z', draft: false, answers: [] }] })
  const s = engagement(b, S, H).filter((x) => x.key.startsWith('checkins-overdue'))
  assert.equal(s.length, 1)
  assert.equal(s[0]!.key, 'checkins-overdue:2026-11-30')
  assert.match(s[0]!.detail, /^Awaiting client: no check-in for the weeks of 30 Nov and 7 Dec/)
  // A week later, a third missed week updates the same occurrence rather than adding another.
  const later = emptyBundle('2026-12-28', { checkins: b.checkins })
  assert.equal(engagement(later, S, H).find((x) => x.key.startsWith('checkins-overdue'))!.key, 'checkins-overdue:2026-11-30')
})

test('an approved skip, onboarding or a paused client gives no engagement signal', () => {
  const skip = emptyBundle(today, { skips: [{ week: '2026-12-07', status: 'approved' }] })
  assert.equal(engagement(skip, S, H).filter((x) => x.key.startsWith('checkins-overdue')).length, 0)
  const fresh = emptyBundle(today, { client: { ...emptyBundle().client, joined: '2026-12-15' }, occurrences: [occ('2026-12-16'), occ('2026-12-18')] })
  assert.equal(engagement(fresh, S, H).length, 0)
  const archived = emptyBundle(today, { client: { ...emptyBundle().client, archived: true } })
  assert.equal(signalsFor(archived, S, H).length, 0)
})

test('seven quiet days with two sessions due is a signal; a low-frequency plan with one is not', () => {
  const base = { observations: [{ key: 'steps', date: '2026-12-10', value: 8000 }], checkins: [{ id: 'k', week: '2026-12-07', submitted_at: '2026-12-13T09:00:00Z', reviewed_at: '2026-12-14T09:00:00Z', draft: false, answers: [] }] }
  const two = emptyBundle(today, { ...base, occurrences: [occ('2026-12-15'), occ('2026-12-18')] })
  const q = engagement(two, S, H).find((x) => x.key.startsWith('quiet-since'))!
  assert.equal(q.key, 'quiet-since:2026-12-13')
  assert.match(q.detail, /nothing logged from 14 Dec to 20 Dec while 2 planned sessions or actions were due/)
  const one = emptyBundle(today, { ...base, occurrences: [occ('2026-12-15')] })
  assert.equal(engagement(one, S, H).filter((x) => x.key.startsWith('quiet-since')).length, 0)
})

test('awaiting coach and awaiting client are kept apart', () => {
  const b = emptyBundle(today, { checkins: [{ id: 'k9', week: '2026-12-14', submitted_at: '2026-12-15T09:00:00Z', reviewed_at: null, draft: true, answers: [] }] })
  const s = engagement(b, S, H).find((x) => x.side === 'coach')!
  assert.match(s.detail, /^Awaiting coach/)
  assert.equal(s.evidence[0]!.href, '/coach/ws/review/k9')
})

test('a check-in that mentions pain is highlighted for human review only', () => {
  const b = emptyBundle(today, { questions: [{ q: 'pain', prompt: 'Any pain or injury this week?', kind: 'yesno' }],
    checkins: [{ id: 'k5', week: '2026-12-14', submitted_at: '2026-12-20T09:00:00Z', reviewed_at: null, draft: false, answers: [{ q: 'pain', option: 'yes', options: null, num: null }] }] })
  const s = signalsFor(b, S, H).find((x) => x.kind === 'concern')!
  assert.match(s.detail, /no training or nutrition change is suggested automatically/)
})

test('a check-in counts as on time up to the day after the client’s own check-in day', () => {
  assert.deepEqual([undefined, 1, 4, 6, 7].map((d) => checkinDeadline(d)('2026-12-14')), ['2026-12-22', '2026-12-22', '2026-12-25', '2026-12-27', '2026-12-22'])
})
