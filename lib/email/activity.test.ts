import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activityEmail, planEmail } from './activity.ts'
import { runEmailJob } from './job.ts'
import { CONTACT } from '../legal.ts'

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

test('a plan change tells the coach the new plan, its price and places, and opens Billing', () => {
  const up = planEmail(WS, { from: 'Starter', to: 'Pro', pence: 2500, places: 40, up: true, clients: 3 }, 'https://x.example.com/')
  assert.equal(up.subject, 'You’re now on Pro: your CoachMetric plan has changed')
  assert.match(up.text, /changed from Starter to Pro\. It’s £25 a month, with room for up to 40 active clients\./)
  assert.ok(up.html.includes(`href="https://x.example.com/coach/${WS}/billing"`))
  assert.match(up.html, />CoachMetric<\/td>/)
  assert.ok(!/active clients\. They all stay|switch these emails off/.test(up.text))
  const down = planEmail(WS, { from: 'Elite', to: 'Pro', pence: 2500, places: 40, up: false, clients: 40 }, 'https://x.example.com')
  assert.match(down.text, /changed from Elite to Pro/)
  assert.ok(!/They all stay/.test(down.text), 'exactly full is not over')
  const ended = planEmail(WS, { from: 'Pro', to: 'Starter', pence: 0, places: 5, up: false, clients: 12 }, 'https://x.example.com')
  assert.match(ended.text, /Your Pro plan has ended, so you’ve moved to Starter\. It’s free, with room for up to 5 active clients\./)
  assert.match(ended.text, /You have 12 active clients\. They all stay/)
  assert.match(ended.html, /You have 12 active clients/)
})

test('the job words a plan email from its row', async () => {
  const sent: string[] = []
  let handed = false
  const rpc = async (fn: string) => {
    if (fn !== 'job_claim_emails' || handed) return { data: [], error: null }
    handed = true
    return { data: [{ outbox_id: 'p', email: 'pt@example.com', kind: 'plan_changed', attempts: 1, ...coach, plan: { from: 'Pro', to: 'Elite', pence: 5000, places: 150, up: true, clients: 9 } }], error: null }
  }
  const fetchImpl = (async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body)).subject); return new Response('{"id":"m"}') }) as typeof fetch
  await runEmailJob({ rpc, token: 'x'.repeat(40), origin: 'https://x.example.com', apiKey: 're_t', from: 'f', fetchImpl, reminders: false })
  assert.deepEqual(sent, ['You’re now on Elite: your CoachMetric plan has changed'])
})

test('nothing in an email looks like a spam trick, and it says who sent it', () => {
  const { html } = activityEmail('message_received', client, 'https://x.example.com')
  assert.ok(!/&#8204;|&zwnj;|\u200b|\u200c/.test(html), 'no invisible filler')
  assert.match(html, /Choudhury Group Ltd, trading as CoachMetric\. Company number 15612868\./)
  const links = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => new URL(m[1]).host)
  assert.deepEqual([...new Set(links)], ['x.example.com'], 'every link and picture is on our own address')
})

test('replies and support mail go to our own domain', () => assert.match(CONTACT, /@coachmetric\.app$/))
