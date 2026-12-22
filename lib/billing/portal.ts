// The Stripe customer portal set-ups the app uses. There are two, so that switching between Pro and Elite
// always goes through our own check that the client list fits the new plan:
//   switch  one confirmation page for a price we choose
//   manage  "Manage billing": card, invoices, billing details and cancelling, but no switching
// Each is found again by its metadata, or made the first time it is needed. Always name one when opening the
// portal: Stripe treats whichever set-up was made first as the account's default.
import type Stripe from 'stripe'

type Features = Stripe.BillingPortal.ConfigurationCreateParams['features']

async function findOrCreate(s: Stripe, key: string, mark: string, features: () => Promise<Features> | Features): Promise<string> {
  const { data } = await s.billingPortal.configurations.list({ active: true, limit: 100 })
  const found = data.find((c) => c.metadata?.[key] === mark)
  if (found) return found.id
  return (await s.billingPortal.configurations.create({ metadata: { [key]: mark }, features: await features() })).id
}

export const switchConfiguration = (s: Stripe, prices: string[]) =>
  findOrCreate(s, 'coachmetric_switch', prices.join(','), async () => ({
    payment_method_update: { enabled: true },
    // Upgrades charge the difference now; downgrades leave a credit towards the next bills.
    subscription_update: {
      enabled: true, default_allowed_updates: ['price'], proration_behavior: 'always_invoice',
      products: await Promise.all(prices.map(async (id) => {
        const { product } = await s.prices.retrieve(id)
        return { product: typeof product === 'string' ? product : product.id, prices: [id] }
      })),
    },
  }))

// Change the mark when the features change, so a new set-up is made.
export const manageConfiguration = (s: Stripe) =>
  findOrCreate(s, 'coachmetric_manage', '1', () => ({
    payment_method_update: { enabled: true },
    invoice_history: { enabled: true },
    customer_update: { enabled: true, allowed_updates: ['name', 'address', 'tax_id'] },
    subscription_cancel: { enabled: true, mode: 'at_period_end' },
  }))
