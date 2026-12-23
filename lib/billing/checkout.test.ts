import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkoutParams, isBased } from './checkout.ts'

const base = { price: 'price_ProTest001', workspace: 'w1', back: 'https://x.test/billing', plan: 'professional', customer: null, email: 'a@example.com' }

test('a UK sale is ours: no tax, pounds only, card only', () => {
  assert.deepEqual(checkoutParams({ ...base, based: 'uk' }), {
    mode: 'subscription', line_items: [{ price: 'price_ProTest001', quantity: 1 }],
    managed_payments: { enabled: false }, automatic_tax: { enabled: false }, adaptive_pricing: { enabled: false },
    allowed_payment_method_types: ['card'],
    client_reference_id: 'w1', subscription_data: { metadata: { workspace_id: 'w1' } }, customer_email: 'a@example.com',
    success_url: 'https://x.test/billing?chose=professional', cancel_url: 'https://x.test/billing?checkout=cancelled',
  })
})

test('an overseas sale is Stripe’s, without the settings Stripe refuses', () => {
  const p = checkoutParams({ ...base, based: 'abroad', customer: 'cus_1' })
  assert.deepEqual(p.managed_payments, { enabled: true })
  for (const k of ['automatic_tax', 'adaptive_pricing', 'allowed_payment_method_types', 'customer_email']) assert.ok(!(k in p), k)
  assert.equal(p.customer, 'cus_1')
  assert.deepEqual(p.subscription_data, { metadata: { workspace_id: 'w1' } }, 'the webhook still finds the business')
})

test('only the two answers count', () => {
  assert.ok(isBased('uk') && isBased('abroad'))
  assert.ok(!isBased(undefined) && !isBased('US'))
})
