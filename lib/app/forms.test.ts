import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toQuestions, formatAnswer, answered, fillProblem } from './forms.ts'

const qs = toQuestions(
  [{ key: 'b', prompt: 'B', position: 2, kind: 'multi' }, { key: 'a', prompt: 'A', position: 1 }, { key: 'w', prompt: 'W', position: 3, kind: 'number', min_value: '0', max_value: '10', unit: 'L' }, { key: 's', prompt: 'S', position: 4, kind: 'scale5' }],
  [{ question_key: 'b', key: 'o2', label: 'Two', position: 2 }, { question_key: 'b', key: 'o1', label: 'One', position: 1 }, { question_key: 'a', key: 'x', label: 'Ex' }],
)

test('questions sort by position, default to required single choice, and parse ranges', () => {
  assert.deepEqual(qs.map((q) => q.key), ['a', 'b', 'w', 's'])
  assert.equal(qs[0].kind, 'choice'); assert.equal(qs[0].required, true)
  assert.deepEqual(qs[1].options.map((o) => o.label), ['One', 'Two'])
  assert.deepEqual([qs[2].min, qs[2].max, qs[2].unit], [0, 10, 'L'])
})

test('answers read back by type', () => {
  const base = { option_key: null, option_keys: null, num_value: null }
  assert.equal(formatAnswer(qs[0], { ...base, question_key: 'a', option_key: 'x' }), 'Ex')
  assert.equal(formatAnswer(qs[1], { ...base, question_key: 'b', option_keys: ['o2', 'o1'] }), 'Two, One')
  assert.equal(formatAnswer(qs[2], { ...base, question_key: 'w', num_value: '2.5' }), '2.5 L')
  assert.equal(formatAnswer(qs[3], { ...base, question_key: 's', num_value: 4 }), '4 / 5')
  assert.equal(formatAnswer(qs[0], undefined), '–')
})

test('answered treats empty values as not answered, and zero as answered', () => {
  assert.equal(answered(undefined), false); assert.equal(answered(''), false); assert.equal(answered([]), false)
  assert.equal(answered(0), true); assert.equal(answered(['o1']), true)
})

test('free text reads back as written; blank is not an answer; what stops a form being sent', () => {
  const [q, n] = toQuestions([{ key: 't', prompt: 'Tell me', position: 1, kind: 'text' }, { key: 'n', prompt: 'How many', position: 2, kind: 'number', min_value: 0, max_value: 5, required: false }], [])
  assert.equal(formatAnswer(q, { question_key: 't', option_key: null, option_keys: null, num_value: null, text_value: 'Two\nlines' }), 'Two\nlines')
  assert.equal(answered('  \n'), false)
  assert.match(fillProblem([q!, n!], { t: ' ' })!, /1 left/)
  assert.match(fillProblem([q!, n!], { t: 'a', n: 9 })!, /between 0 and 5/)
  assert.match(fillProblem([q!, n!], { t: 'a'.repeat(1001) })!, /1,000 characters/)
  assert.equal(fillProblem([q!, n!], { t: 'a' }), null)
})
