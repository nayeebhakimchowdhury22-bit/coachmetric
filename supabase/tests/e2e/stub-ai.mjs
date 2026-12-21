// A loopback stand-in for the Anthropic Messages API, for browser tests only (AI_PROVIDER_BASE=http://127.0.0.1:54340).
// It never calls out. It answers from the facts in the request, so the app's checks can pass or fail on purpose:
// GET /__mode?m=ok|badnumber|malformed|timeout|ratelimit|refusal switches behaviour; GET /__calls lists what it saw
// (to prove names never leave the app). TEST ONLY.
import http from 'node:http'

let mode = 'ok'
const calls = []
const reply = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
const message = (text, stop = 'end_turn') => ({ id: 'msg_stub', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }],
  stop_reason: stop, stop_sequence: null, usage: { input_tokens: 120, output_tokens: 80 } })

function answer(body) {
  const sys = String(body.system ?? '')
  const user = String(body.messages?.[0]?.content ?? '')
  const data = JSON.parse(user.replace(/^<data>\n/, '').replace(/\n<\/data>$/, ''))
  const facts = data.facts ?? []
  const pick = (t) => facts.find((f) => f.tone === t) ?? facts[0]
  if (sys.includes('weekly summary')) {
    const w = pick('win'), c = pick('change') ?? w
    const out = { win: `Worth noting: ${w.fact}`, change: `Main change: ${c.fact}`, question: 'How did the week feel overall?', follow_up: 'Check in on the plan for next week.', cites: [w.id, c.id] }
    if (mode === 'badnumber') out.win = 'They logged 97 sessions this week.'
    return JSON.stringify(out)
  }
  if (sys.includes('Draft a short, personal reply')) {
    const f = facts[0]
    const ack = f ? `Thanks for the update; ${f.fact.charAt(0).toLowerCase()}${f.fact.slice(1)}` : 'Thanks for the update.'
    const v = (x) => `Hi [name], ${x}`
    return JSON.stringify({ balanced: v(`${ack} Let's keep the plan as it is this week. What felt hardest?`), short: v('thanks for checking in. What felt hardest?'),
      warm: v(`${ack} Really pleased you kept at it. What felt hardest?`), direct: v(`${ack} Keep the plan as it is. What felt hardest?`) })
  }
  if (sys.includes('Choose the one query')) return JSON.stringify(/feedback|reply|response/i.test(data.question ?? '') ? { query: 'awaiting_feedback' } : { query: 'none' })
  return JSON.stringify({})
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/__mode') { mode = url.searchParams.get('m') || 'ok'; return reply(res, 200, { mode }) }
  if (url.pathname === '/__calls') return reply(res, 200, calls)
  if (url.pathname === '/__reset') { calls.length = 0; return reply(res, 200, { ok: true }) }
  if (req.method !== 'POST' || !url.pathname.endsWith('/v1/messages')) return reply(res, 404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } })
  let raw = ''
  req.on('data', (c) => (raw += c))
  req.on('end', () => {
    const body = JSON.parse(raw)
    calls.push({ system: String(body.system).slice(0, 80), user: body.messages?.[0]?.content, model: body.model })
    if (mode === 'timeout') return setTimeout(() => reply(res, 200, message('{}')), 30000)
    if (mode === 'ratelimit') return reply(res, 429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } })
    if (mode === 'refusal') return reply(res, 200, message('', 'refusal'))
    if (mode === 'malformed') return reply(res, 200, message('Sure! Here is a summary of the week.'))
    try { reply(res, 200, message(answer(body))) } catch { reply(res, 200, message('not json')) }
  })
}).listen(54340, '127.0.0.1', () => console.log('stub-ai on 54340'))
