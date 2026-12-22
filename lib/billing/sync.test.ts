import { test } from 'node:test'
import assert from 'node:assert/strict'
import Stripe from 'stripe'
import { handleStripeEvent, subscriptionIdOf } from './sync.ts'

const WS = '11111111-2222-4333-8444-555555555555'
const PRICE = 'price_TestPro000025'
const ELITE = 'price_TestElite00050'
const planFor = (price: string | null) => (price === PRICE ? 'professional' : price === ELITE ? 'business' : null)

function sub(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'sub_Test123456', object: 'subscription', status: 'active', customer: 'cus_Test123456',
    cancel_at_period_end: false, metadata: { workspace_id: WS },
    items: { data: [{ price: { id: PRICE }, current_period_end: 1800000000 }] }, ...over,
  } as unknown as Stripe.Subscription
}
function ev(type: string, object: Record<string, unknown>, over: Partial<Stripe.Event> = {}) {
  return { id: 'evt_Test' + Math.random().toString(36).slice(2, 12), type, livemode: false, data: { object }, ...over } as unknown as Stripe.Event
}
function fakeDb(opts: { done?: boolean; syncResult?: string; failSync?: boolean } = {}) {
  const calls: [string, Record<string, unknown>][] = []
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    calls.push([fn, args])
    if (fn === 'billing_begin_event') return { data: opts.done ? 'done' : 'new', error: null }
    if (fn === 'billing_sync_plan') return opts.failSync ? { data: null, error: { message: 'x' } } : { data: opts.syncResult ?? 'synced_active', error: null }
    if (fn === 'billing_workspace_for_customer') return { data: WS, error: null }
    return { data: null, error: null }
  }
  return { rpc, calls }
}
const deps = (db: ReturnType<typeof fakeDb>, s = sub()) =>
  ({ rpc: db.rpc, token: 't'.repeat(40), planForPrice: planFor, retrieveSubscription: async () => s })

test('finds the subscription in each event shape', () => {
  assert.equal(subscriptionIdOf(ev('customer.subscription.updated', { id: 'sub_A1234567' })), 'sub_A1234567')
  assert.equal(subscriptionIdOf(ev('checkout.session.completed', { subscription: 'sub_B1234567' })), 'sub_B1234567')
  assert.equal(subscriptionIdOf(ev('invoice.paid', { parent: { subscription_details: { subscription: 'sub_C1234567' } } })), 'sub_C1234567')
  assert.equal(subscriptionIdOf(ev('invoice.payment_failed', { subscription: 'sub_D1234567' })), 'sub_D1234567')
})

test('uses Stripe current state, not the event snapshot', async () => {
  const db = fakeDb()
  // The event says incomplete, but Stripe now says active: active wins.
  const r = await handleStripeEvent(ev('customer.subscription.updated', { id: 'sub_Test123456', status: 'incomplete' }), deps(db))
  assert.equal(r.status, 200)
  const sync = db.calls.find(([f]) => f === 'billing_sync_plan')![1]
  assert.equal(sync.status, 'active')
  assert.equal(sync.ws, WS)
  assert.equal(sync.price, PRICE)
  assert.equal(sync.plan_code, 'professional')
  assert.equal(sync.period_end, new Date(1800000000 * 1000).toISOString())
  assert.equal(db.calls.at(-1)![0], 'billing_finish_event')
})

test('the price on the subscription decides the plan, and an unknown price gives none', async () => {
  const planSent = async (id: string) => {
    const db = fakeDb()
    await handleStripeEvent(ev('customer.subscription.updated', { id: 'sub_Test123456' }),
      deps(db, sub({ items: { data: [{ price: { id }, current_period_end: 1800000000 }] } })))
    return db.calls.find(([f]) => f === 'billing_sync_plan')![1].plan_code
  }
  assert.equal(await planSent(ELITE), 'business')
  assert.equal(await planSent('price_SomethingElse'), null)
})

test('a retried event that was already handled does nothing', async () => {
  const db = fakeDb({ done: true })
  const r = await handleStripeEvent(ev('invoice.paid', { subscription: 'sub_Test123456' }), deps(db))
  assert.deepEqual(r, { status: 200, outcome: 'duplicate' })
  assert.equal(db.calls.length, 1)
})

test('live-mode events are refused outright', async () => {
  const db = fakeDb()
  const r = await handleStripeEvent(ev('invoice.paid', {}, { livemode: true }), deps(db))
  assert.equal(r.status, 400)
  assert.equal(db.calls.length, 0)
})

test('in live mode live events are handled and test events are refused', async () => {
  const db = fakeDb()
  const live = { ...deps(db), live: true }
  assert.equal((await handleStripeEvent(ev('invoice.paid', { subscription: 'sub_Test123456' }), live)).status, 400)
  assert.equal(db.calls.length, 0)
  const r = await handleStripeEvent(ev('invoice.paid', { subscription: 'sub_Test123456' }, { livemode: true }), live)
  assert.equal(r.status, 200)
  assert.ok(db.calls.some(([f]) => f === 'billing_sync_plan'))
})

test('irrelevant events are recorded and ignored', async () => {
  const db = fakeDb()
  const r = await handleStripeEvent(ev('product.created', {}), deps(db))
  assert.equal(r.outcome, 'ignored')
  assert.equal(db.calls.some(([f]) => f === 'billing_sync_plan'), false)
})

test('when Stripe or the database fails, answer 500 so Stripe retries later', async () => {
  const down = fakeDb()
  const r1 = await handleStripeEvent(ev('invoice.paid', { subscription: 'sub_Test123456' }),
    { ...deps(down), retrieveSubscription: async () => { throw new Error('timeout') } })
  assert.equal(r1.status, 500)
  assert.equal(down.calls.some(([f]) => f === 'billing_finish_event'), false, 'not marked done, so the retry is handled')
  const r2 = await handleStripeEvent(ev('invoice.paid', { subscription: 'sub_Test123456' }), deps(fakeDb({ failSync: true })))
  assert.equal(r2.status, 500)
})

test('without workspace metadata the customer link is used', async () => {
  const db = fakeDb()
  await handleStripeEvent(ev('invoice.payment_failed', { subscription: 'sub_Test123456' }), deps(db, sub({ metadata: {}, status: 'past_due' })))
  assert.ok(db.calls.some(([f]) => f === 'billing_workspace_for_customer'))
  assert.equal(db.calls.find(([f]) => f === 'billing_sync_plan')![1].status, 'past_due')
})

test('signatures are checked against the exact raw body', () => {
  const s = new Stripe('sk_test_unused')
  const secret = 'whsec_test_secret'
  const payload = JSON.stringify({ id: 'evt_Test12345678', type: 'invoice.paid', livemode: false, data: { object: {} } })
  const header = s.webhooks.generateTestHeaderString({ payload, secret })
  assert.equal(s.webhooks.constructEvent(payload, header, secret).id, 'evt_Test12345678')
  // Re-serialised JSON (what a parsed-then-stringified body would be) fails.
  assert.throws(() => s.webhooks.constructEvent(payload.replace('{"id"', '{ "id"'), header, secret))
  assert.throws(() => s.webhooks.constructEvent(payload, header, 'whsec_other'))
})
