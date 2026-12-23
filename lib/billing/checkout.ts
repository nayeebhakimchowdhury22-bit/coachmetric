// What we ask Stripe Checkout for. No secrets and no network here.
import type Stripe from 'stripe'

// Where the coach says their business is. Only asked while STRIPE_OVERSEAS is on.
export type Based = 'uk' | 'abroad'
export const isBased = (v: unknown): v is Based => v === 'uk' || v === 'abroad'

type Input = {
  based: Based; price: string; workspace: string; back: string; plan: string
  customer: string | null; email: string | undefined
}

export function checkoutParams(i: Input): Stripe.Checkout.SessionCreateParams {
  return {
    mode: 'subscription',
    line_items: [{ price: i.price, quantity: 1 }],
    ...(i.based === 'abroad'
      // Stripe is the seller (merchant of record): it works out, adds and pays over VAT or sales tax, shows the
      // local currency and picks the payment methods. It refuses the tax, currency and card settings used below.
      ? { managed_payments: { enabled: true } }
      // Our own sale. CoachMetric isn't VAT registered, so nothing may add VAT and coaches pay exactly the listed
      // price. Managed Payments has to be off by name: it is on by default in the Stripe account. The rest keeps
      // the price in pounds and paid by card.
      : {
          managed_payments: { enabled: false },
          automatic_tax: { enabled: false },
          adaptive_pricing: { enabled: false },
          allowed_payment_method_types: ['card' as const],
        }),
    client_reference_id: i.workspace,
    subscription_data: { metadata: { workspace_id: i.workspace } },
    ...(i.customer ? { customer: i.customer } : { customer_email: i.email }),
    success_url: `${i.back}?chose=${i.plan}`,
    cancel_url: `${i.back}?checkout=cancelled`,
  }
}
