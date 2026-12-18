import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inviteEmail, sendInviteEmail } from './invite.ts'

const link = 'https://staging.example.com/join#abc123'

test('the email names the coach, carries the link and nothing else personal', () => {
  const m = inviteEmail('Carter Coaching', link)
  assert.equal(m.subject, 'Carter Coaching invited you to CoachMetric')
  assert.match(m.text, /join#abc123/)
  assert.match(m.html, /href="https:\/\/staging\.example\.com\/join#abc123"/)
  assert.doesNotMatch(m.text + m.html, /\b(weight|kg|sleep|steps)\b/i)
})

test('a business name cannot inject markup', () => {
  const m = inviteEmail('<img src=x onerror=alert(1)>', link)
  assert.doesNotMatch(m.html, /<img/)
  assert.match(m.html, /&lt;img/)
})

test('without a key nothing is sent and the caller is told', async () => {
  let called = false
  const r = await sendInviteEmail({ to: 'a@example.com', business: 'B', link, idempotencyKey: '1',
    fetchImpl: (async () => { called = true; return new Response('{}') }) as typeof fetch })
  assert.deepEqual(r, { sent: false, reason: 'not_configured' })
  assert.equal(called, false)
})

test('sends once with an idempotency key and reports provider failures', async () => {
  const seen: RequestInit[] = []
  const ok = (async (_u: unknown, init: RequestInit) => { seen.push(init); return new Response('{}', { status: 200 }) }) as typeof fetch
  const r = await sendInviteEmail({ apiKey: 're_test', from: 'CoachMetric <no-reply@send.example.com>', to: 'a@example.com',
    business: 'B', link, idempotencyKey: 'inv-1', fetchImpl: ok })
  assert.deepEqual(r, { sent: true })
  assert.equal((seen[0].headers as Record<string, string>)['Idempotency-Key'], 'invite-inv-1')
  assert.deepEqual(JSON.parse(String(seen[0].body)).to, ['a@example.com'])

  const bad = (async () => new Response('nope', { status: 422 })) as typeof fetch
  const r2 = await sendInviteEmail({ apiKey: 're_test', from: 'x@send.example.com', to: 'a@example.com',
    business: 'B', link, idempotencyKey: 'inv-2', fetchImpl: bad })
  assert.deepEqual(r2, { sent: false, reason: 'failed' })
})
