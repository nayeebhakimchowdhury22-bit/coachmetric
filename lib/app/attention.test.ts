import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attentionQueue, type AttentionClient } from './attention.ts'

const now = new Date('2026-12-19T12:00:00Z')
const base = { now, today: '2026-12-19', lastWeek: '2026-12-07', drafts: new Set<string>(), skips: new Set<string>(), overdueActions: new Map<string, number>(), coveredLastWeek: new Set<string>(), intakeDone: new Set<string>() }
const c = (id: string, o: Partial<AttentionClient> = {}): AttentionClient => ({ id, name: id.toUpperCase(), joined: '2026-11-01', daysLogged7: 3, lastEntry: '2026-12-18', ...o })

test('an overdue check-in outranks a fresh one, and both outrank quiet clients', () => {
  const rows = attentionQueue({ ...base, intakeDone: new Set(['a', 'b', 'q']), coveredLastWeek: new Set(['q']),
    clients: [c('a'), c('b'), c('q', { daysLogged7: 0, lastEntry: '2026-12-01' })],
    waiting: [{ checkin_id: 'k1', client_id: 'a', submitted_at: '2026-12-19T06:00:00Z' }, { checkin_id: 'k2', client_id: 'b', submitted_at: '2026-12-16T09:00:00Z' }] })
  assert.deepEqual(rows.map((r) => r.client.id), ['b', 'a', 'q'])
  assert.equal(rows[0]!.reasons[0]!.text, 'Check-in waiting 3 days')
  assert.equal(rows[1]!.reasons[0]!.text, 'Check-in waiting 6 h')
  assert.equal(rows[2]!.reasons[0]!.text, 'Nothing logged since 1 Dec')
  assert.equal(rows[0]!.checkinId, 'k2')
})

test('a saved draft shows as drafted, not overdue', () => {
  const rows = attentionQueue({ ...base, intakeDone: new Set(['a']), drafts: new Set(['k1']), clients: [c('a')], waiting: [{ checkin_id: 'k1', client_id: 'a', submitted_at: '2026-12-10T09:00:00Z' }] })
  assert.deepEqual(rows[0]!.reasons.map((r) => r.kind), ['draft'])
})

test('new clients are not flagged for last week or for a quiet week', () => {
  const rows = attentionQueue({ ...base, intakeDone: new Set(['n']), clients: [c('n', { joined: '2026-12-16', daysLogged7: 0, lastEntry: null })], waiting: [] })
  assert.equal(rows.length, 0)
})

test('missed check-in, skip request, overdue actions and intake each give a reason; nothing to do gives no row', () => {
  const rows = attentionQueue({ ...base, skips: new Set(['s']), overdueActions: new Map([['m', 2]]), intakeDone: new Set(['s', 'ok']), coveredLastWeek: new Set(['s', 'ok']),
    clients: [c('m'), c('s'), c('ok')], waiting: [] })
  const m = rows.find((r) => r.client.id === 'm')!
  assert.deepEqual(m.reasons.map((r) => r.text), ['2 overdue actions', 'No check-in last week', 'No starting answers'])
  assert.deepEqual(rows.find((r) => r.client.id === 's')!.reasons.map((r) => r.kind), ['skip'])
  assert.equal(rows.find((r) => r.client.id === 'ok'), undefined)
})

test('last week’s check-in is only missed once the client’s own check-in day has come', () => {
  // Wednesday 16 December: a Thursday client still has a day to send it, a Tuesday client is late.
  const rows = attentionQueue({ ...base, today: '2026-12-16', intakeDone: new Set(['tue', 'thu']), clients: [c('tue', { checkinDay: 2 }), c('thu', { checkinDay: 4 })], waiting: [] })
  assert.deepEqual(rows.map((r) => [r.client.id, r.reasons.map((x) => x.kind)]), [['tue', ['missed']]])
})

test('with the same reasons, whoever has waited longest comes first', () => {
  const rows = attentionQueue({ ...base, intakeDone: new Set(['a', 'b']), clients: [c('a'), c('b')],
    waiting: [{ checkin_id: 'k1', client_id: 'a', submitted_at: '2026-12-17T09:00:00Z' }, { checkin_id: 'k2', client_id: 'b', submitted_at: '2026-12-15T09:00:00Z' }] })
  assert.deepEqual(rows.map((r) => r.client.id), ['b', 'a'])
  assert.equal(Math.floor(rows[0]!.waited!), 99)
})
