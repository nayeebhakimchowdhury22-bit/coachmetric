import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readStopToken, stopLinks, stopToken } from './unsubscribe.ts'
import { runEmailJob } from './job.ts'

const S = 's'.repeat(40), P = '6509c4a7-db94-47a9-946b-b9602de4b95f', Q = '7509c4a7-db94-47a9-946b-b9602de4b95f'

test('an unsubscribe link works only for the person and the kind it was signed for', () => {
  const t = stopToken(P, 'updates', S)
  assert.deepEqual(readStopToken(t, S), { person: P, kind: 'updates' })
  for (const bad of [t.replace(P, Q), t.replace('updates', 'reminders'), t.replace('updates', 'plan'), t.slice(0, -1), t + '.x', `${P}.updates.`, '', null])
    assert.equal(readStopToken(bad, S), null, String(bad))
  assert.equal(readStopToken(t, 'o'.repeat(40)), null)
  assert.equal(readStopToken(t, undefined), null)
})

test('optional emails carry the unsubscribe button and link; plan emails and an older database do not', async () => {
  const sent: { headers?: Record<string, string>; text: string; html: string }[] = []
  const base = { email: 'a@example.com', attempts: 1, workspace_id: P, to_coach: false, business: 'Peak' }
  const plan = { from: 'Starter', to: 'Pro', pence: 2500, places: 40, up: true, clients: 1 }
  let handed = false
  const rpc = async (fn: string) => {
    if (fn !== 'job_claim_emails') return { data: null, error: null }
    const data = handed ? [] : [
      { ...base, outbox_id: 'a', kind: 'message_received', person: P }, { ...base, outbox_id: 'b', kind: 'daily_reminder', person: P },
      { ...base, outbox_id: 'c', kind: 'plan_changed', plan, person: P }, { ...base, outbox_id: 'd', kind: 'message_received' }]
    handed = true
    return { data, error: null }
  }
  const fetchImpl = (async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{"id":"m"}') }) as typeof fetch
  await runEmailJob({ rpc, token: S, origin: 'https://x.example.com/', apiKey: 're_t', from: 'f', fetchImpl, reminders: false })
  for (const [i, kind] of [[0, 'updates'], [1, 'reminders']] as const) {
    const l = stopLinks('https://x.example.com', P, kind, S)
    assert.deepEqual(sent[i].headers, { 'List-Unsubscribe': `<${l.oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' })
    assert.ok(sent[i].text.includes(l.page) && sent[i].html.includes(`href="${l.page}"`))
  }
  for (const i of [2, 3]) assert.ok(!sent[i].headers && !/unsubscribe/i.test(sent[i].text + sent[i].html))
})
