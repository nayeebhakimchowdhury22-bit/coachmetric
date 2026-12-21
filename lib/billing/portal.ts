// The Stripe customer portal set-up used for switching between Pro and Elite. Kept apart from the default
// portal ("Manage billing"), which only handles cards, invoices and cancelling, so a switch always goes
// through our own check that the client list fits the new plan.
import type Stripe from 'stripe'

const KEY = 'coachmetric_switch'

export async function switchConfiguration(s: Stripe, prices: string[]): Promise<string> {
  const mark = prices.join(',')
  const { data } = await s.billingPortal.configurations.list({ active: true, limit: 100 })
  const found = data.find((c) => c.metadata?.[KEY] === mark)
  if (found) return found.id
  const products = await Promise.all(prices.map(async (id) => {
    const { product } = await s.prices.retrieve(id)
    return { product: typeof product === 'string' ? product : product.id, prices: [id] }
  }))
  const made = await s.billingPortal.configurations.create({
    metadata: { [KEY]: mark },
    features: {
      payment_method_update: { enabled: true },
      // Upgrades charge the difference now; downgrades leave a credit towards the next bills.
      subscription_update: { enabled: true, default_allowed_updates: ['price'], proration_behavior: 'always_invoice', products },
    },
  })
  return made.id
}
