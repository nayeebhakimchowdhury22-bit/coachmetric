// CM09 worked regression fixtures from the alignment spec (page 7).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weightFlag, weekStat, answerChanges, signed, kg1, type DayWeight, type Phase } from './flags.ts'
import { addDays } from '../domain/dates.ts'
import { toQuestions } from './forms.ts'

const PREV = '2026-12-07', CUR = '2026-12-14' // Mondays
// Previous week: 7 readings, mean 77.3. Current week: 6 readings (Thursday missing), mean 76.6.
const prevVals = [77.6, 77.5, 77.3, 77.2, 77.3, 77.1, 77.1]
const curVals = [76.9, 76.8, 76.6, null, 76.5, 76.4, 76.4]
const days: DayWeight[] = [
  ...prevVals.map((kg, i) => ({ date: addDays(PREV, i), kg })),
  ...curVals.flatMap((kg, i) => (kg === null ? [] : [{ date: addDays(CUR, i), kg }])),
]
const phase: Phase = { name: 'Cut', goal: 'lose', starts_on: '2026-11-02', ends_on: null, planned_rate_pct: 0.5, baseline_kg: 79.1 }

test('weekly means use seven local dates and count only recorded days', () => {
  const p = weekStat(days, PREV), c = weekStat(days, CUR)
  assert.equal(kg1(p.mean!), '77.3'); assert.equal(p.days, 7)
  assert.equal(kg1(c.mean!), '76.6'); assert.equal(c.days, 6) // shown as 6/7
  assert.equal(c.end, '2026-12-20')
})

test('77.3 kg to 76.6 kg is −0.7 kg and −0.91%, flagged faster than a 0.50% loss target', () => {
  const f = weightFlag(days, CUR, phase)
  assert.equal(signed(f.change_kg!, 1), '−0.7')
  assert.equal(signed(f.rate_pct!, 2), '−0.91')
  assert.equal(f.planned_pct, -0.5)
  assert.equal(f.pace, 'faster')
})

test('against 79.1 kg at phase start the change is −2.5 kg', () => {
  assert.equal(signed(weightFlag(days, CUR, phase).since_phase_kg!, 1), '−2.5')
})

test('compares in the intended direction only', () => {
  assert.equal(weightFlag(days, CUR, { ...phase, goal: 'gain' }).pace, 'other_way')
  assert.equal(weightFlag(days, CUR, { ...phase, planned_rate_pct: 1 }).pace, 'slower')
  assert.equal(weightFlag(days, CUR, { ...phase, goal: 'maintain', planned_rate_pct: null }).pace, null)
})

test('pace needs four weigh-ins in each week, a phase and a planned rate', () => {
  const thin = days.filter((d) => d.date < CUR || d.date <= addDays(CUR, 2)) // 3 readings this week
  const f = weightFlag(thin, CUR, phase)
  assert.equal(f.pace, null); assert.match(f.pace_reason!, /at least 4/)
  assert.ok(f.rate_pct !== null) // the rate is still shown, only the flag waits
  assert.equal(weightFlag(days, CUR, null).pace, null)
  assert.match(weightFlag(days, CUR, { ...phase, planned_rate_pct: null }).pace_reason!, /planned weekly rate/)
})

test('no rate without a positive baseline week', () => {
  const f = weightFlag(days.filter((d) => d.date >= CUR), CUR, phase)
  assert.equal(f.rate_pct, null); assert.equal(f.change_kg, null)
})

test('lb converts with 0.45359237 before averaging', () => {
  const lb = [170.4, 170.6].map((v) => v * 0.45359237)
  const s = weekStat(lb.map((kg, i) => ({ date: addDays(CUR, i), kg })), CUR)
  assert.ok(Math.abs(s.mean! - 170.5 * 0.45359237) < 1e-9)
})

test('energy 4/5 to 2/5 is down 2; sleep 3/5 stays unchanged', () => {
  const qs = toQuestions([
    { key: 'energy', prompt: 'Energy this week', position: 1, kind: 'scale5' },
    { key: 'sleep', prompt: 'Sleep quality', position: 2, kind: 'scale5' },
    { key: 'mood', prompt: 'Mood', position: 3, kind: 'choice' },
  ], [{ question_key: 'mood', key: 'ok', label: 'OK', position: 1 }, { question_key: 'mood', key: 'good', label: 'Good', position: 2 }])
  const ch = answerChanges(qs,
    [{ question_key: 'energy', option_key: null, num_value: 2 }, { question_key: 'sleep', option_key: null, num_value: 3 }, { question_key: 'mood', option_key: 'ok' }],
    qs,
    [{ question_key: 'energy', option_key: null, num_value: 4 }, { question_key: 'sleep', option_key: null, num_value: '3' }, { question_key: 'mood', option_key: 'good' }])
  assert.deepEqual(ch.map((c) => [c.key, c.status, c.delta, c.from, c.to]), [
    ['energy', 'down', -2, '4/5', '2/5'],
    ['sleep', 'same', 0, '3/5', '3/5'],
    ['mood', 'changed', null, 'Good', 'OK'],
  ])
})

test('numeric choice options (built-in 1 to 5 picker) compare as numbers', () => {
  const qs = toQuestions([{ key: 'energy', prompt: 'Energy this week', position: 1, kind: 'choice' }],
    ['1', '2', '3', '4', '5'].map((k, i) => ({ question_key: 'energy', key: k, label: k, position: i + 1 })))
  const [c] = answerChanges(qs, [{ question_key: 'energy', option_key: '2' }], qs, [{ question_key: 'energy', option_key: '4' }])
  assert.deepEqual([c!.status, c!.delta], ['down', -2])
})
