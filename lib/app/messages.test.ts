import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byDay, findPeople, linkify, mergeMsgs, preview, replyText, unreadFor } from './messages.ts'

test('linkify links only http(s) addresses and keeps the text as typed', () => {
  assert.deepEqual(linkify('see https://example.com/a?b=1.'), [{ text: 'see ' }, { text: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' }, { text: '.' }])
  assert.deepEqual(linkify('javascript:alert(1) and ftp://x'), [{ text: 'javascript:alert(1) and ftp://x' }])
  assert.deepEqual(linkify('no links'), [{ text: 'no links' }])
  const p = linkify('<a href="https://evil">x</a>')
  assert.ok(p.every((x) => !('href' in x) || x.href.startsWith('https://')))
})

test('replyText', () => {
  assert.equal(replyText(null), null)
  assert.equal(replyText(1), 'Usually replies within 1 hour')
  assert.equal(replyText(4), 'Usually replies within 4 hours')
  assert.equal(replyText(24), 'Usually replies within a day')
  assert.equal(replyText(72), 'Usually replies within 3 days')
  assert.equal(replyText(30), 'Usually replies within 30 hours')
})

test('byDay groups in the workspace time zone', () => {
  const g = byDay([
    { id: '1', from_coach: true, body: 'a', created_at: '2026-12-18T23:30:00Z' },
    { id: '2', from_coach: false, body: 'b', created_at: '2026-12-19T00:30:00Z' },
  ], 'Europe/London')
  assert.equal(g.length, 2)
  assert.equal(byDay([{ id: '1', from_coach: true, body: 'a', created_at: '2026-12-18T23:30:00Z' }, { id: '2', from_coach: false, body: 'b', created_at: '2026-12-19T00:30:00Z' }], 'America/New_York').length, 1)
})

test('unread and merge', () => {
  const m = [
    { id: 'a', from_coach: true, body: 'x', created_at: '2026-12-19T10:00:00Z' },
    { id: 'b', from_coach: false, body: 'y', created_at: '2026-12-19T11:00:00Z' },
  ]
  assert.equal(unreadFor(m, false, null), 1)
  assert.equal(unreadFor(m, false, '2026-12-19T10:30:00Z'), 0)
  assert.equal(unreadFor(m, true, '2026-12-19T10:30:00Z'), 1)
  assert.equal(mergeMsgs(m, [m[1]]), m)
  assert.deepEqual(mergeMsgs([m[1]], [m[0]]).map((x) => x.id), ['a', 'b'])
  assert.equal(preview('a  b\nc'), 'a b c')
  assert.equal(preview('x'.repeat(100), 10).length, 10)
})

test('findPeople matches every typed word, ignoring case, accents and order', () => {
  const people = [{ name: 'Zoë Example' }, { name: 'Avery Example' }, { name: 'Blake Sample' }]
  const names = (q: string) => findPeople(people, q).map((p) => p.name)
  assert.deepEqual(names('  '), ['Zoë Example', 'Avery Example', 'Blake Sample'])
  assert.deepEqual(names('zoe'), ['Zoë Example'])
  assert.deepEqual(names('EXAMPLE av'), ['Avery Example'])
  assert.deepEqual(names('nobody'), [])
})
