import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitQueue, missingFor, hoursSince, statusOf, viewRows, medianReplyHours, nameMatches, pickRange, type QueueCheckin, type SkipRow } from './queue.ts'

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
  const m = missingFor('2026-12-15', clients, [{ client_id: '1', week_start: '2026-12-07' }, { client_id: '2', week_start: '2026-11-30' }],
    [skip('3', 'approved'), skip('4', 'pending'), { ...skip('2', 'approved'), week_start: '2026-11-30' }])
  assert.deepEqual(m.map((x) => [x.name, x.skipPending]), [['Al', false], ['Di', true]])
  assert.deepEqual([m[0]!.week, m[0]!.due], ['2026-12-07', '2026-12-14'])
})

test('a client is only missing once their own check-in day comes', () => {
  const clients = [{ id: 'mon', name: 'Mo', day: 1 }, { id: 'thu', name: 'Thea', day: 4 }, { id: 'sun', name: 'Sunny', day: 7 }]
  const on = (today: string, sent: { client_id: string; week_start: string }[] = []) => missingFor(today, clients, sent, []).map((m) => `${m.name} ${m.due}`)
  assert.deepEqual(on('2026-12-15'), ['Sunny 2026-12-13', 'Mo 2026-12-14'])
  assert.deepEqual(on('2026-12-17'), ['Sunny 2026-12-13', 'Mo 2026-12-14', 'Thea 2026-12-17'])
  // On Sunday 20 December the Sunday client's new check-in is due; last week's no longer counts.
  assert.deepEqual(on('2026-12-20', [{ client_id: 'mon', week_start: '2026-12-07' }]), ['Thea 2026-12-17', 'Sunny 2026-12-20'])
})

test('hours since never goes negative', () => {
  assert.equal(hoursSince('2026-12-15T12:00:00Z', new Date('2026-12-15T10:00:00Z')), 0)
  assert.equal(hoursSince('2026-12-15T00:00:00Z', new Date('2026-12-16T00:00:00Z')), 24)
})

test('status: reply beats draft, draft beats waiting time, overdue from two days', () => {
  const now = new Date('2026-12-16T09:00:00Z')
  assert.equal(statusOf(row({ submitted_at: '2026-12-15T09:00:00Z' }), now), 'pending')
  assert.equal(statusOf(row({ submitted_at: '2026-12-14T09:00:00Z' }), now), 'overdue')
  assert.equal(statusOf(row({ submitted_at: '2026-12-14T09:00:01Z' }), now), 'pending')
  assert.equal(statusOf(row({ submitted_at: '2026-12-01T09:00:00Z', draft_at: '2026-12-02T09:00:00Z' }), now), 'draft')
  assert.equal(statusOf(row({ draft_at: '2026-12-15T09:00:00Z', reviewed_at: '2026-12-15T10:00:00Z' }), now), 'reviewed')
})

test('tabs: to review holds everything without a sent reply (drafts too), oldest first; others newest first', () => {
  const now = new Date('2026-12-16T09:00:00Z')
  const rows = [
    row({ id: 'p', submitted_at: '2026-12-15T09:00:00Z' }),
    row({ id: 'o', submitted_at: '2026-12-10T09:00:00Z' }),
    row({ id: 'd', submitted_at: '2026-12-12T09:00:00Z', draft_at: '2026-12-13T09:00:00Z' }),
    row({ id: 'r', submitted_at: '2026-12-11T09:00:00Z', reviewed_at: '2026-12-11T15:00:00Z' }),
  ]
  assert.deepEqual(viewRows(rows, 'waiting', now).map((r) => r.id), ['o', 'd', 'p'])
  assert.deepEqual(viewRows(rows, 'overdue', now).map((r) => r.id), ['o'])
  assert.deepEqual(viewRows(rows, 'drafts', now).map((r) => r.id), ['d'])
  assert.deepEqual(viewRows(rows, 'reviewed', now).map((r) => r.id), ['r'])
  assert.deepEqual(viewRows(rows, 'all', now).map((r) => r.id), ['p', 'd', 'r', 'o'])
  assert.deepEqual(viewRows(rows, 'all', now, 'oldest').map((r) => r.id), ['o', 'r', 'd', 'p'])
  assert.deepEqual(viewRows(rows, 'missing', now), [])
})

test('median reply time uses replied check-ins only, and is null without any', () => {
  assert.equal(medianReplyHours([row({})]), null)
  const r = (h: number) => row({ submitted_at: '2026-12-14T00:00:00Z', reviewed_at: new Date(Date.parse('2026-12-14T00:00:00Z') + h * 3600000).toISOString() })
  assert.equal(medianReplyHours([r(2), r(10), r(4), row({})]), 4)
  assert.equal(medianReplyHours([r(2), r(10)]), 6)
})

test('name search ignores case and spaces; unknown ranges fall back to eight weeks', () => {
  assert.ok(nameMatches('Avery Example', '  avery '))
  assert.ok(nameMatches('Avery Example', ''))
  assert.ok(!nameMatches('Avery Example', 'blake'))
  assert.equal(pickRange('4').weeks, 4)
  assert.equal(pickRange('99').weeks, 8)
  assert.equal(pickRange(undefined).weeks, 8)
})
