// A stand-in for the few Stripe API calls billing makes, for local browser tests only (TEST ONLY). The app
// reaches it through STRIPE_API_BASE, which lib/env.ts refuses outside APP_ENV=local and off loopback.
// Checkout and the portal are plain pages with one button; pressing it changes the pretend subscription and
// sends the app a signed webhook, as Stripe does. No card details, no money, nothing talks to Stripe.
//   POST /__set {status, cancel_at_period_end}  -> changes the held subscription and sends the webhook
//   POST /__reset                               -> forgets everything from an earlier run
//   GET  /__stats                               -> what the app asked for, for assertions
import http from 'node:http'
import Stripe from 'stripe'

const PORT = Number(process.env.STUB_STRIPE_PORT ?? 54350)
const APP = process.env.E2E_APP || 'http://localhost:3000'
const SECRET = process.env.STRIPE_WEBHOOK_SECRET
const signer = new Stripe('sk_test_unused')
const configs = [], sessions = new Map(), stats = { checkout: [], portal: [], configs }
let sub = null, n = 0, ev = Date.now()

const read = async (req) => { let b = ''; for await (const c of req) b += c; return b }
const json = (res, body, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
const page = (res, id, title) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>${title}</title><h1>${title}</h1><form method="post" action="/pay/${id}"><button>Confirm</button></form>`) }
async function webhook(type) {
  const payload = JSON.stringify({ id: `evt_Stub${++ev}`, object: 'event', type, livemode: false, data: { object: { id: sub.id, object: 'subscription' } } })
  const r = await fetch(`${APP}/api/stripe/webhook`, { method: 'POST', body: payload, headers: { 'stripe-signature': signer.webhooks.generateTestHeaderString({ payload, secret: SECRET }) } })
  return (await r.json()).outcome
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://stub'), p = u.pathname
  const raw = req.method === 'POST' ? await read(req) : ''
  if (p === '/__stats') return json(res, { ...stats, sub })
  if (p === '/__reset') { configs.length = stats.checkout.length = stats.portal.length = 0; sub = null; return json(res, {}) }
  if (p === '/__set') { Object.assign(sub, JSON.parse(raw)); return json(res, { outcome: await webhook('customer.subscription.updated') }) }
  if (p.startsWith('/page/')) return page(res, p.slice(6), 'Pretend Stripe')
  if (p.startsWith('/pay/')) {
    const s = sessions.get(p.slice(5))
    if (s.kind === 'checkout') sub = { id: `sub_Stub0000${++n}`, object: 'subscription', status: 'active', customer: s.customer ?? 'cus_StubCoach1', cancel_at_period_end: false,
      metadata: { workspace_id: s.ws }, items: { data: [{ id: `si_Stub${n}`, price: { id: s.price }, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] } }
    else sub.items.data[0].price.id = s.price
    await webhook(s.kind === 'checkout' ? 'customer.subscription.created' : 'customer.subscription.updated')
    res.writeHead(303, { location: s.back }); return res.end()
  }
  const f = new URLSearchParams(raw), id = `s${sessions.size + 1}`
  if (p === '/v1/checkout/sessions') {
    stats.checkout.push(Object.fromEntries(f))
    sessions.set(id, { kind: 'checkout', price: f.get('line_items[0][price]'), ws: f.get('subscription_data[metadata][workspace_id]'), customer: f.get('customer'), back: f.get('success_url') })
    return json(res, { id: `cs_test_${id}`, object: 'checkout.session', url: `http://127.0.0.1:${PORT}/page/${id}` })
  }
  if (p === '/v1/billing_portal/sessions') {
    stats.portal.push(Object.fromEntries(f))
    sessions.set(id, { kind: 'change', price: f.get('flow_data[subscription_update_confirm][items][0][price]'), back: f.get('flow_data[after_completion][redirect][return_url]') })
    return json(res, { id: `bps_${id}`, object: 'billing_portal.session', url: `http://127.0.0.1:${PORT}/page/${id}` })
  }
  if (p === '/v1/billing_portal/configurations' && req.method === 'GET') return json(res, { object: 'list', data: configs, has_more: false })
  if (p === '/v1/billing_portal/configurations') {
    const c = { id: `bpc_stub${configs.length + 1}`, object: 'billing_portal.configuration', metadata: Object.fromEntries(['coachmetric_switch', 'coachmetric_manage'].filter((k) => f.has(`metadata[${k}]`)).map((k) => [k, f.get(`metadata[${k}]`)])) }
    configs.push(c); return json(res, c)
  }
  if (p.startsWith('/v1/prices/')) return json(res, { id: p.slice(11), object: 'price', product: `prod_${p.slice(17)}` })
  if (p.startsWith('/v1/subscriptions/') && sub && p.endsWith(sub.id)) return json(res, sub)
  json(res, { error: { type: 'invalid_request_error', message: `no stub for ${req.method} ${p}` } }, 404)
}).listen(PORT, '127.0.0.1', () => console.log('stub stripe on', PORT))
