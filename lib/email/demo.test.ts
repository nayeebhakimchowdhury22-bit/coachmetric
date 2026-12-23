import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoGuestEmail, demoHostEmail, runDemoEmails, type DemoBooking } from './demo.ts'

const KEY = 'k'.repeat(40), O = { origin: 'https://www.example.com/', secret: KEY }
const B: DemoBooking = { starts_at: '2026-12-28T10:15:00+00:00', guest_name: 'Ana Test', guest_email: 'ana@example.com', best_time: 'evening', time_zone: 'Asia/Dubai' }
const ics = (m: { attachments: { content: string }[] }) => Buffer.from(m.attachments[0].content, 'base64').toString().replace(/\r\n /g, '')

test('the visitor’s confirmation: when, a diary link and a calendar file', () => {
  const m = demoGuestEmail(B, O)
  assert.equal(m.to, 'ana@example.com'); assert.equal(m.replyTo, 'info@coachmetric.app')
  for (const body of [m.text, m.html]) {
    assert.ok(body.includes('Monday 28 December at 10:15am UK time (2:15pm Dubai time)'))
    assert.match(body, /https:\/\/www\.example\.com\/demo\/diary\?t=\d+\./)
    assert.match(body, /We’ll email it to you before we start/)
  }
  assert.match(m.html, /icons\/icon-192\.png/)
  assert.match(ics(m), /DTSTART:20261228T101500Z/)
  const linked = demoGuestEmail(B, { ...O, meeting: 'https://meet.example.com/abc' })
  assert.match(linked.text, /meet\.example\.com\/abc/); assert.match(ics(linked), /LOCATION:https:\/\/meet\.example\.com\/abc/)
  assert.doesNotMatch(linked.text, /before we start/)
})
test('the founder’s notice: who, their address, when suits them; replying writes to them', () => {
  const m = demoHostEmail(B, O)
  assert.equal(m.to, 'info@coachmetric.app'); assert.equal(m.replyTo, 'ana@example.com')
  for (const s of ['Ana Test', 'ana@example.com', 'Evenings', 'Dubai', '10:15am UK time']) { assert.ok(m.text.includes(s), s); assert.ok(m.html.includes(s), s) }
  assert.match(m.text, /calendar\.google\.com\S+add=ana%40example\.com/)
  assert.doesNotMatch(demoHostEmail(B, { ...O, meeting: 'https://meet.example.com/abc' }).text, /add=ana/)
  assert.match(ics(m), /SUMMARY:CoachMetric demo: Ana Test/)
})
test('sends both, reports each, and leaves everything waiting without a provider', async () => {
  const calls: [string, Record<string, unknown>][] = [], sent: { to: string[]; attachments: unknown[] }[] = [], keys: string[] = []
  const rpc = async (fn: string, args: Record<string, unknown>) => { calls.push([fn, args]); return { data: fn === 'job_claim_demo_emails' ? (['guest', 'host'] as const).map((recipient) => ({ ...B, booking_id: 'b1', recipient, attempts: 1 })) : null, error: null } }
  const fetchImpl = (async (_: string, i: RequestInit) => { sent.push(JSON.parse(String(i.body))); keys.push((i.headers as Record<string, string>)['Idempotency-Key']); return sent.length === 1 ? Response.json({ id: 'p1' }) : new Response('', { status: 500 }) }) as unknown as typeof fetch
  assert.deepEqual(await runDemoEmails({ ...O, rpc }), { claimed: 0, accepted: 0, failed: 0 }); assert.equal(calls.length, 0)
  assert.deepEqual(await runDemoEmails({ ...O, rpc, apiKey: 're_x', from: 'a@b.c', fetchImpl }), { claimed: 2, accepted: 1, failed: 1 })
  assert.deepEqual(sent.map((s) => s.to[0]), ['ana@example.com', 'info@coachmetric.app']); assert.ok(sent.every((s) => s.attachments.length === 1))
  assert.deepEqual(keys, ['demo-b1-guest', 'demo-b1-host'])
  assert.deepEqual(calls.slice(1).map(([, a]) => [a.who, a.accepted, a.error_code]), [['guest', true, null], ['host', false, '500']])
})
