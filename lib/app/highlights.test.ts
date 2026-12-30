import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerHighlights, dailyHighlight, topHighlights, weightHighlight } from './highlights.ts'
import type { AnswerChange, WeightFlag } from './flags.ts'

const ch = (key: string, from: string, to: string, o: Partial<AnswerChange> = {}): AnswerChange => ({ key, prompt: `${key}?`, from, to, delta: null, status: 'changed', ...o })

test('built-in answers read as plain sentences with the right direction', () => {
  const h = answerHighlights([ch('sleep', 'Poor', 'Good'), ch('stress', 'Moderate', 'Low'), ch('energy', '4', '3', { delta: -1, status: 'down' })], [])
  assert.deepEqual(h.map((x) => [x.text, x.tone]), [['Sleep improved from Poor to Good', 'good'], ['Stress eased from Moderate to Low', 'good'], ['Energy fell from 4 to 3', 'watch']])
})

test('a coach’s own wording never gets a judgement, and unordered choices are left to the full list', () => {
  const h = answerHighlights([ch('sleep', 'Rough', 'Fine'), ch('soreness', '2/5', '4/5', { delta: 2, status: 'up', prompt: 'How sore were you?' }), ch('win', 'Gym PB', 'Slept better')], [])
  assert.deepEqual(h.map((x) => [x.text, x.tone]), [['How sore were you: 2/5 to 4/5', 'plain']])
})

test('unchanged, first-time and written answers are not changes; an injury comes first', () => {
  const h = answerHighlights([ch('sleep', 'Good', 'Good', { status: 'same' }), ch('energy', '–', '4', { status: 'new' }), ch('note', 'a', 'b', { status: 'written' }), ch('challenge', 'Travel', 'Niggle or injury'), ch('sleep', 'Poor', 'Great')], [])
  assert.deepEqual(topHighlights(h).map((x) => x.key), ['challenge', 'sleep'])
})

test('daily averages need four entries in both weeks and a real difference', () => {
  assert.equal(dailyHighlight('steps', [9000, 9000, 9000], [5000, 5000, 5000, 5000]), null)
  assert.equal(dailyHighlight('steps', [5100, 5000, 5000, 5000], [5000, 5000, 5000, 5000]), null)
  assert.equal(dailyHighlight('steps', [8000, 8000, 8000, 8000], [5000, 5000, 5000, 5000])!.text, 'Steps averaged 8,000 a day, up from 5,000')
  assert.equal(dailyHighlight('sleep_hours', [6, 6, 6, 6], [7, 7, 7, 7])!.text, 'Slept 6.0 h a night, down from 7.0 h')
})

test('weight says how it compares with the plan, and says nothing without two weeks of weigh-ins', () => {
  const wf = { change_kg: 0.6, pace: 'faster' } as WeightFlag
  assert.equal(weightHighlight(wf, (k) => k, 'kg')!.text, 'Weight up 0.6 kg, faster than planned')
  assert.equal(weightHighlight({ ...wf, change_kg: null }, (k) => k, 'kg'), null)
})

test('at most three, one per measure', () => {
  const h = (key: string, score: number, metric: string | null) => ({ key, text: key, tone: 'plain' as const, score, href: '', metric })
  assert.deepEqual(topHighlights([h('a', 1, 'sleep_hours'), h('b', 2, 'sleep_hours'), h('c', 1.5, null), h('d', 1.2, null), h('e', 1.1, null)]).map((x) => x.key), ['b', 'c', 'd'])
})
