import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startSteps } from './get-started.ts'

const base = { invited: false, joined: [] as string[], assigned: false, replied: false, waiting: null as string | null }
const done = (x: Partial<typeof base>) => startSteps('w', { ...base, ...x })?.map((s) => s.done)

test('steps follow what the coach has done', () => {
  assert.deepEqual(done({}), [false, false, false])
  assert.deepEqual(done({ invited: true }), [true, false, false])
  assert.deepEqual(done({ joined: ['a'] }), [true, false, false]) // joined from an older invitation
  assert.deepEqual(done({ invited: true, assigned: true }), [true, true, false])
})
test('a waiting check-in is one tap away', () => assert.equal(startSteps('w', { ...base, waiting: 'k1' })![2]!.href, '/coach/w/review/k1'))
test('the list goes once a reply is sent', () => assert.equal(done({ replied: true }), undefined))
