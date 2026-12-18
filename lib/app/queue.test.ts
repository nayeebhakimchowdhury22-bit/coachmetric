import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitQueue, missingFor, hoursSince, type QueueCheckin, type SkipRow } from './queue.ts'

const row = (o: Partial<QueueCheckin>): QueueCheckin => ({ id: 'x', client_id: 'c', name: 'N', week_start: '2026-12-07', submitted_at: '2026-12-14T09:00:00Z',
  reviewed_at: null, acknowledged_at: null, draft_at: null, actions_total: 0, actions_done: 0, ...o })

test('splits the queue into waiting (oldest first), drafts and replied', () => {
  const q = splitQueue([
    row({ id: 'a', submitted_at: '2026-12-15T09:00:00Z' }),
    row({ id: 'b', submitted_at: '2026-12-14T09:00:00Z' }),
    row({ id: 'c', draft_at: '2026-12-15T10:00:00Z' }),
    row({ id: 'd', reviewed_at: '2026-12-15T11:00:00Z', draft_at: null }),
  ])
  assert.deepEqual(q.waiting.map((r) => r.id), ['b', 'a'])
  assert.deepEqual(q.drafts.map((r) => r.id), ['c'])
  assert.deepEqual(q.reviewed.map((r) => r.id), ['d'])
})

test('missing leaves out sent check-ins and approved skips, and marks pending skips', () => {
  const clients = [{ id: '1', name: 'Bo' }, { id: '2', name: 'Al' }, { id: '3', name: 'Cy' }, { id: '4', name: 'Di' }]
  const skip = (client_id: string, status: string): SkipRow => ({ id: client_id, client_id, name: '', week_start: '2026-12-07', reason: 'travel', status, requested_at: '' })
  const m = missingFor('2026-12-07', clients, [{ client_id: '1', week_start: '2026-12-07' }, { client_id: '2', week_start: '2026-11-30' }],
    [skip('3', 'approved'), skip('4', 'pending'), { ...skip('2', 'approved'), week_start: '2026-11-30' }])
  assert.deepEqual(m.map((x) => [x.name, x.skipPending]), [['Al', false], ['Di', true]])
})

test('hours since never goes negative', () => {
  assert.equal(hoursSince('2026-12-15T12:00:00Z', new Date('2026-12-15T10:00:00Z')), 0)
  assert.equal(hoursSince('2026-12-15T00:00:00Z', new Date('2026-12-16T00:00:00Z')), 24)
})
