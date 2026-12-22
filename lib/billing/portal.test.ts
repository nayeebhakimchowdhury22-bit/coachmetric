import { test } from 'node:test'
import assert from 'node:assert/strict'
import type Stripe from 'stripe'
import { manageConfiguration, switchConfiguration } from './portal.ts'

function fake(existing: { id: string; metadata: Record<string, string> }[] = [], products = ['prod_pro', 'prod_elite']) {
  const created: Record<string, unknown>[] = []
  const s = {
    prices: { retrieve: async (id: string) => ({ id, product: id === 'price_a' ? products[0] : products[1] }) },
    billingPortal: { configurations: {
      list: async () => ({ data: existing }),
      create: async (p: Record<string, unknown>) => { created.push(p); return { id: 'bpc_new' } },
    } },
  } as unknown as Stripe
  return { s, created }
}

test('reuses the configuration made earlier for the same prices', async () => {
  const f = fake([{ id: 'bpc_other', metadata: {} }, { id: 'bpc_ours', metadata: { coachmetric_switch: 'price_a,price_b' } }])
  assert.equal(await switchConfiguration(f.s, ['price_a', 'price_b']), 'bpc_ours')
  assert.equal(f.created.length, 0)
})

test('makes one when prices are new: price switches only, difference settled straight away', async () => {
  const f = fake([{ id: 'bpc_old', metadata: { coachmetric_switch: 'price_x,price_y' } }])
  assert.equal(await switchConfiguration(f.s, ['price_a', 'price_b']), 'bpc_new')
  const p = f.created[0] as unknown as Stripe.BillingPortal.ConfigurationCreateParams
  assert.deepEqual(p.features.subscription_update, {
    enabled: true, default_allowed_updates: ['price'], proration_behavior: 'always_invoice',
    products: [{ product: 'prod_pro', prices: ['price_a'] }, { product: 'prod_elite', prices: ['price_b'] }],
  })
  assert.deepEqual(p.metadata, { coachmetric_switch: 'price_a,price_b' })
})

test('Manage billing has its own set-up: cards, invoices and cancelling at the end of the month, never switching', async () => {
  const f = fake([{ id: 'bpc_switch', metadata: { coachmetric_switch: 'price_a,price_b' } }])
  assert.equal(await manageConfiguration(f.s), 'bpc_new')
  const p = f.created[0] as unknown as Stripe.BillingPortal.ConfigurationCreateParams
  assert.equal(p.features.subscription_update, undefined)
  assert.deepEqual(p.features.subscription_cancel, { enabled: true, mode: 'at_period_end' })
  assert.equal(p.features.payment_method_update?.enabled && p.features.invoice_history?.enabled, true)
  assert.deepEqual(p.metadata, { coachmetric_manage: '1' })
  assert.equal(await manageConfiguration(fake([{ id: 'bpc_m', metadata: { coachmetric_manage: '1' } }]).s), 'bpc_m')
})
