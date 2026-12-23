import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planForPrice, planPrices, planState, tooManyClients, TIERS } from './plans.ts'
import { PLANS } from '../../components/pricing-plans.ts'

const env = { STRIPE_PRICE_PRO: 'price_ProTest001', STRIPE_PRICE_ELITE: 'price_EliteTest1', STRIPE_PRICE_PROFESSIONAL: 'price_OldProf001' }

test('each Stripe price maps to one plan, and an unknown price to none', () => {
  assert.equal(planForPrice(env, 'price_ProTest001'), 'professional')
  assert.equal(planForPrice(env, 'price_EliteTest1'), 'business')
  assert.equal(planForPrice(env, 'price_Unknown001'), null)
  assert.equal(planForPrice(env, null), null)
  assert.equal(planForPrice({}, undefined as unknown as null), null, 'an unset price never matches a missing one')
})

test('the earlier £39 price still counts as Pro but is never sold', () => {
  assert.equal(planForPrice(env, 'price_OldProf001'), 'professional')
  assert.deepEqual(planPrices(env), { professional: 'price_ProTest001', business: 'price_EliteTest1' })
  assert.deepEqual(planPrices({ STRIPE_PRICE_PROFESSIONAL: 'price_OldProf001' }), {})
})

test('the same price set for both plans sells neither', () => {
  const same = { STRIPE_PRICE_PRO: 'price_Same00001', STRIPE_PRICE_ELITE: 'price_Same00001' }
  assert.deepEqual(planPrices(same), {})
  assert.equal(planForPrice(same, 'price_Same00001'), null)
})

test('a plan smaller than the current client list is refused', () => {
  assert.equal(tooManyClients(40, 40), 0)
  assert.equal(tooManyClients(40, 52), 12)
})

const row = { plan: 'professional', status: 'active', provider_subscription_ref: 'sub_1', price_ref: 'price_ProTest001', cancel_at_period_end: false }
test('what a coach can do with each plan', () => {
  assert.equal(planState(row, 'professional', env), 'current')
  assert.equal(planState(row, 'business', env), 'change')
  assert.equal(planState({ ...row, price_ref: 'price_OldProf001' }, 'professional', env), 'change', 'move from the old price to the new one')
  assert.equal(planState({ ...row, provider_subscription_ref: null }, 'professional', env), 'subscribe', 'a free trial is not a paid plan')
  assert.equal(planState({ ...row, status: 'canceled' }, 'business', env), 'subscribe')
  assert.equal(planState({ ...row, status: 'past_due' }, 'business', env), 'fix_payment')
  assert.equal(planState({ ...row, cancel_at_period_end: true }, 'business', env), 'renew_first')
  assert.equal(planState(row, 'business', { STRIPE_PRICE_PRO: 'price_ProTest001' }), 'unavailable')
})

test('plan names, prices and places match the landing page', () => {
  for (const t of TIERS) {
    const p = PLANS.find((x) => x.name === t.name)!
    assert.deepEqual([p.price! * 100, p.upTo], [t.pence, t.places])
  }
})
