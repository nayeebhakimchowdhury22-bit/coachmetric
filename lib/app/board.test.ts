import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerSummary, eventWhen, excerpt, linkHost, newClientView, pollShares, sortFeed, toLocalInput, answersOpen, isPast } from './board.ts'

const row = (id: string, pinned: boolean, published_at: string | null, updated_at = '2026-12-01T00:00:00Z') => ({ id, pinned, published_at, updated_at })

test('pinned items come first, then the newest', () => {
  const out = sortFeed([row('a', false, '2026-12-01T10:00:00Z'), row('b', true, '2026-11-01T10:00:00Z'), row('c', false, '2026-12-05T10:00:00Z'), row('d', false, null, '2026-12-03T00:00:00Z')])
  assert.deepEqual(out.map((r) => r.id), ['b', 'c', 'd', 'a'])
})

test('the new-client preview keeps published Everyone items only', () => {
  const rows = [
    { id: '1', status: 'published', audience: 'everyone' }, { id: '2', status: 'published', audience: 'selected' },
    { id: '3', status: 'draft', audience: 'everyone' }, { id: '4', status: 'archived', audience: 'everyone' },
  ] as const
  assert.deepEqual(newClientView([...rows]).map((r) => r.id), ['1'])
})

test('event times read in the event’s own zone', () => {
  // 08:30 UTC on 4 July is 09:30 in London (summer time).
  assert.equal(eventWhen({ starts_at: '2027-07-04T08:30:00Z', ends_at: '2027-07-04T10:00:00Z', time_zone: 'Europe/London' }), 'Sun 4 Jul 2027, 09:30 to 11:00 BST')
  assert.equal(eventWhen({ starts_at: '2027-01-10T09:00:00Z', ends_at: null, time_zone: 'Europe/London' }), 'Sun 10 Jan 2027, 09:00 GMT')
  assert.equal(toLocalInput('2027-07-04T08:30:00Z', 'Europe/London'), '2027-07-04T09:30')
  assert.equal(toLocalInput('2027-07-04T23:30:00Z', 'Europe/London'), '2027-07-05T00:30')
  assert.equal(toLocalInput(null, 'Europe/London'), '')
})

test('answers close at the start; an event is past once it ends', () => {
  const now = new Date('2027-01-10T09:30:00Z')
  assert.equal(answersOpen({ starts_at: '2027-01-10T09:00:00Z' }, now), false)
  assert.equal(answersOpen({ starts_at: '2027-01-10T10:00:00Z' }, now), true)
  assert.equal(isPast({ starts_at: '2027-01-10T09:00:00Z', ends_at: '2027-01-10T10:00:00Z' }, now), false)
  assert.equal(isPast({ starts_at: '2027-01-10T09:00:00Z', ends_at: null }, now), true)
})

test('summaries give counts, never names', () => {
  assert.equal(answerSummary('event', new Map([['going', 4], ['not_going', 1]])), "4 going · 1 can't make it")
  assert.equal(answerSummary('event', new Map()), 'No answers yet')
  assert.equal(answerSummary('poll', new Map([['a', 1]])), '1 vote')
  assert.equal(answerSummary('poll', new Map([['a', 2], ['b', 3]])), '5 votes')
  assert.equal(answerSummary('post', new Map()), '')
})

test('poll shares add up to 100', () => {
  const opts = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(pollShares(opts, new Map([['a', 1], ['b', 1], ['c', 1]])).map((s) => s.pct), [34, 33, 33])
  assert.deepEqual(pollShares(opts, new Map([['a', 2], ['b', 1]])).map((s) => s.pct), [67, 33, 0])
  assert.deepEqual(pollShares(opts, new Map()).map((s) => s.pct), [0, 0, 0])
})

test('links show their host; excerpts cut at a word', () => {
  assert.equal(linkHost('https://www.video.example.com/watch?v=1'), 'video.example.com')
  assert.equal(linkHost('not a url'), '')
  assert.equal(excerpt('\n\nFirst line here.\nSecond line.'), 'First line here.')
  const long = 'word '.repeat(60)
  const e = excerpt(long, 40)
  assert.ok(e.endsWith('…') && e.length <= 41, e)
})
