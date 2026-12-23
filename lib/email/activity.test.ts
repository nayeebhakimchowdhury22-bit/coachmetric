import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activityEmail } from './activity.ts'
import { runEmailJob } from './job.ts'

const WS = '6509c4a7-db94-47a9-946b-b9602de4b95f'
const client = { workspace_id: WS, to_coach: false, business: 'Peak <Form>' }
const coach = { workspace_id: WS, to_coach: true, business: null }

test('each email is CoachMetric branded, says what happened and opens the right page', () => {
  const cases = [
    [activityEmail('message_received', client, 'https://x.example.com/'), 'Peak <Form> sent you a message on CoachMetric', `/c/${WS}/messages`],
    [activityEmail('message_received', coach, 'https://x.example.com'), 'A client sent you a message on CoachMetric', `/coach/${WS}/messages`],
    [activityEmail('checkin_reviewed', client, 'https://x.example.com'), 'Peak <Form> has reviewed your check-in', `/c/${WS}/checkin`],
    [activityEmail('board_post', client, 'https://x.example.com'), 'Peak <Form> posted an update on CoachMetric', `/c/${WS}/board`],
    [activityEmail('board_guide', client, 'https://x.example.com'), 'Peak <Form> posted a guide on CoachMetric', `/c/${WS}/board`],
    [activityEmail('board_event', client, 'https://x.example.com'), 'Peak <Form> posted an event on CoachMetric', `/c/${WS}/board`],
    [activityEmail('board_poll', client, 'https://x.example.com'), 'Peak <Form> posted a poll on CoachMetric', `/c/${WS}/board`],
  ] as const
  for (const [m, subject, path] of cases) {
    assert.equal(m.subject, subject)
    assert.ok(m.text.includes(`https://x.example.com${path}`))
    assert.ok(m.html.includes(`href="https://x.example.com${path}"`))
    assert.match(m.html, /src="https:\/\/x\.example\.com\/icons\/icon-192\.png"/)
    assert.match(m.html, />CoachMetric<\/td>/)
    assert.match(m.text, /switch these emails off/)
    assert.ok(!m.html.includes('<Form>'))
  }
})

test('sending straight after an action skips the reminder search and words each email from its row', async () => {
  const calls: string[] = [], sent: { subject: string; to: string[] }[] = []
  let handed = false
  const rpc = async (fn: string) => {
    calls.push(fn)
    if (fn !== 'job_claim_emails') return { data: null, error: null }
    const data = handed ? [] : [
      { outbox_id: 'a', email: 'c@example.com', kind: 'message_received', attempts: 1, ...client },
      { outbox_id: 'b', email: 'pt@example.com', kind: 'message_received', attempts: 1, ...coach },
    ]
    handed = true
    return { data, error: null }
  }
  const fetchImpl = (async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{"id":"m"}') }) as typeof fetch
  const s = await runEmailJob({ rpc, token: 'x'.repeat(40), origin: 'https://x.example.com', apiKey: 're_t', from: 'f', fetchImpl, reminders: false, maxBatches: 1 })
  assert.equal(s.accepted, 2)
  assert.ok(!calls.includes('job_enqueue_reminders'))
  assert.deepEqual(sent.map((x) => [x.to[0], x.subject]), [
    ['c@example.com', 'Peak <Form> sent you a message on CoachMetric'], ['pt@example.com', 'A client sent you a message on CoachMetric']])
})
