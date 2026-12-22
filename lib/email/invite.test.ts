import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inviteEmail, sendInviteEmail } from './invite.ts'

const link = 'https://staging.example.com/join#abc123'

test('the email names the coach, carries the link and nothing else personal', () => {
  const m = inviteEmail('Carter Coaching', link)
  assert.equal(m.subject, 'Carter Coaching invited you to CoachMetric')
  assert.match(m.text, /join#abc123/)
  assert.match(m.html, /href="https:\/\/staging\.example\.com\/join#abc123"/)
  assert.doesNotMatch(m.text + m.html.replace(/<[^>]+>/g, " "), /\b(weight|kg|sleep|steps)\b/i)
})

test('a business name cannot inject markup', () => {
  const m = inviteEmail('<img src=x onerror=alert(1)>', link)
  assert.doesNotMatch(m.html, /<img src=x/)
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

test('branding colours the mark, panel and button; plain keeps the CoachMetric green', () => {
  const b = inviteEmail({ business: 'Carter Coaching', theme: 'brand', brand: '#1e3a8a' }, link)
  assert.match(b.html, /background-color:#1e3a8a;color:#ffffff/)
  assert.match(b.html, />CC<\/div>/)
  assert.match(b.html, />Carter Coaching<\/td>/)
  assert.match(b.html, /You’re invited\./)
  assert.equal((b.html.match(/class="e-step"/g) ?? []).length, 3)
  const p = inviteEmail({ business: 'Carter Coaching', theme: 'plain', brand: '#1e3a8a' }, link)
  assert.doesNotMatch(p.html, /#1e3a8a/)
  assert.match(p.html, /background-color:#047857/)
})

test('a pale brand colour still gives a readable button', () => {
  const m = inviteEmail({ business: 'Sun Club', brand: '#facc15' }, link)
  assert.match(m.html, /background-color:#facc15;color:#0e1b16/)
})

test('replies reach the coach only when they opt in; otherwise the CoachMetric inbox', async () => {
  const seen: RequestInit[] = []
  const ok = (async (_u: unknown, init: RequestInit) => { seen.push(init); return new Response('{}', { status: 200 }) }) as typeof fetch
  const base = { apiKey: 're_test', from: 'x@send.example.com', to: 'a@example.com', business: 'B', link, fetchImpl: ok }
  await sendInviteEmail({ ...base, idempotencyKey: 'r1' })
  await sendInviteEmail({ ...base, idempotencyKey: 'r2', replyTo: 'coach@example.com' })
  const [a, b] = seen.map((s) => JSON.parse(String(s.body)))
  assert.equal(a.reply_to, 'info@coachmetric.com')
  assert.doesNotMatch(a.text, /reply to this email/)
  assert.equal(b.reply_to, 'coach@example.com')
  assert.match(b.text, /You can reply to this email to reach B\./)
})

test('a branded invite shows the coach logo over a brand line, with the business name as alt text', () => {
  const logo = 'https://coachmetric-staging.vercel.app/brand/6509c4a7-db94-47a9-946b-b9602de4b95f/0123456789abcdef-logo.png'
  const m = inviteEmail({ business: 'Peak <Form>', theme: 'brand', brand: '#1e3a8a', logo }, 'https://example.com/join#t')
  assert.match(m.html, /<img src="https:\/\/coachmetric-staging\.vercel\.app\/brand\/[^"]+-logo\.png" alt="Peak &lt;Form&gt;"/)
  assert.ok(!m.html.includes('<Form>'))
  // The plain style and non-https addresses never show an image.
  assert.ok(!inviteEmail({ business: 'Peak', theme: 'plain', logo }, 'https://example.com/join#t').html.includes('-logo.png'))
  assert.ok(!inviteEmail({ business: 'Peak', theme: 'brand', logo: 'javascript:alert(1)' }, 'https://example.com/join#t').html.includes('javascript:'))
  // The plain-text version never mentions the image.
  assert.ok(!m.text.includes('logo.png'))
})

test('every invitation carries the CoachMetric logo and name, whatever the coach’s style', () => {
  for (const theme of ['brand', 'plain'] as const) {
    const m = inviteEmail({ business: 'Peak Form', theme, brand: '#1e3a8a' }, link)
    assert.match(m.html, /src="https:\/\/staging\.example\.com\/icons\/icon-192\.png"/)
    assert.match(m.html, />CoachMetric<\/td>/)
    assert.match(m.html, /CoachMetric · check-ins and training/)
  }
  // The Settings preview uses this site's own copy of the logo.
  assert.match(inviteEmail('Peak Form', link, true).html, /src="\/icons\/icon-192\.png"/)
})
