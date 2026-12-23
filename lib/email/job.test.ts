import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runEmailJob, tokenMatches } from './job.ts'
import { reminderEmail } from './reminders.ts'

const TOKEN = 'x'.repeat(40)

// An in-memory stand-in for the four database job functions.
function fakeDb(rows: { outbox_id: string; email: string; kind: 'checkin_reminder' | 'coach_missed_checkins' }[]) {
  const reports: Record<string, unknown>[] = []
  let handed = false
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    assert.equal(args.token, TOKEN)
    if (fn === 'job_enqueue_reminders') return { data: rows.length, error: null }
    if (fn === 'job_claim_emails') {
      const out = handed ? [] : rows.map((r) => ({ ...r, attempts: 1 }))
      handed = true
      return { data: out, error: null }
    }
    if (fn === 'job_report_email') { reports.push(args); return { data: null, error: null } }
    throw new Error('unexpected ' + fn)
  }
  return { rpc, reports }
}

test('reminder emails are generic: no names, no measurements, link to sign-in only', () => {
  for (const k of ['checkin_reminder', 'coach_missed_checkins', 'daily_reminder'] as const) {
    const m = reminderEmail(k, 'https://staging.example.com/')
    assert.equal(m.subject, 'You have an update in CoachMetric')
    assert.match(m.text, /https:\/\/staging\.example\.com\/sign-in/)
    // Content only: the markup's own CSS (font-weight and so on) is not content.
    const words = m.html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
    assert.doesNotMatch(m.text + words, /\b(weight|kg|sleep|steps|energy|hunger)\b/i)
    assert.doesNotMatch(m.html, /<script/i)
    // The only picture is the CoachMetric logo, the same address for everyone (so it can't track anybody).
    assert.deepEqual(m.html.match(/<img[^>]+src="[^"]+"/g)?.map((x) => x.split('src=')[1]), ['"https://staging.example.com/icons/icon-192.png"'])
    assert.match(m.text, /info@coachmetric\.app/)
    assert.match(m.html, /info@coachmetric\.app/)
  }
})

test('sends each claimed email once with a stable idempotency key and reports the result', async () => {
  const db = fakeDb([
    { outbox_id: 'a1', email: 'one@example.com', kind: 'checkin_reminder' },
    { outbox_id: 'b2', email: 'two@example.com', kind: 'coach_missed_checkins' },
  ])
  const sent: { key: string; to: string }[] = []
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    const h = init.headers as Record<string, string>
    const body = JSON.parse(String(init.body))
    sent.push({ key: h['Idempotency-Key'], to: body.to[0] })
    return body.to[0] === 'two@example.com'
      ? new Response('{}', { status: 503 })
      : new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 })
  }) as typeof fetch
  const s = await runEmailJob({ rpc: db.rpc, token: TOKEN, origin: 'https://staging.example.com',
    apiKey: 're_test', from: 'CoachMetric <no-reply@example.com>', fetchImpl })
  assert.deepEqual(s, { queued: 2, claimed: 2, accepted: 1, failed: 1, skipped: null })
  assert.deepEqual(sent.map((x) => x.key), ['outbox-a1', 'outbox-b2'])
  assert.deepEqual(db.reports.map((r) => [r.outbox_id, r.accepted, r.provider_id, r.error_code]),
    [['a1', true, 'msg_1', null], ['b2', false, null, '503']])
})

test('a provider outage is reported as a failure (status 0), not thrown', async () => {
  const db = fakeDb([{ outbox_id: 'c3', email: 'three@example.com', kind: 'checkin_reminder' }])
  const fetchImpl = (async () => { throw new TypeError('network down') }) as typeof fetch
  const s = await runEmailJob({ rpc: db.rpc, token: TOKEN, origin: 'https://x.example.com', apiKey: 're_test', from: 'f', fetchImpl })
  assert.equal(s.failed, 1)
  assert.equal(db.reports[0].error_code, '0')
})

test('without provider settings nothing is claimed, so no retries are used up', async () => {
  const db = fakeDb([{ outbox_id: 'd4', email: 'four@example.com', kind: 'checkin_reminder' }])
  const s = await runEmailJob({ rpc: db.rpc, token: TOKEN, origin: 'https://x.example.com' })
  assert.deepEqual(s, { queued: 1, claimed: 0, accepted: 0, failed: 0, skipped: 'email_not_configured' })
  assert.equal(db.reports.length, 0)
})

test('failure logs carry a status only, never the address', async () => {
  const db = fakeDb([{ outbox_id: 'e5', email: 'private-person@example.com', kind: 'checkin_reminder' }])
  const logged: string[] = []
  const orig = console.error
  console.error = (...a: unknown[]) => { logged.push(JSON.stringify(a)) }
  try {
    await runEmailJob({ rpc: db.rpc, token: TOKEN, origin: 'https://x.example.com', apiKey: 're_test', from: 'f',
      fetchImpl: (async () => new Response('bounce for private-person@example.com', { status: 422 })) as typeof fetch })
  } finally { console.error = orig }
  assert.ok(logged.length > 0)
  assert.doesNotMatch(logged.join(' '), /private-person|example\.com/)
})

test('the job token comparison rejects short, missing and wrong tokens', () => {
  assert.equal(tokenMatches(TOKEN, TOKEN), true)
  assert.equal(tokenMatches(TOKEN + 'y', TOKEN), false)
  assert.equal(tokenMatches(null, TOKEN), false)
  assert.equal(tokenMatches('short', 'short'), false)
  assert.equal(tokenMatches(TOKEN, undefined), false)
})
