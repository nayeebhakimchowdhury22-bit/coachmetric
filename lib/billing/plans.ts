// The plans a coach can hold, and how they map to Stripe prices. No secrets and no network here.
// The database plan codes are from the first release: 'professional' is sold as Pro, 'business' as Elite.
export type PaidPlan = 'professional' | 'business'
type Prices = { STRIPE_PRICE_PRO?: string; STRIPE_PRICE_ELITE?: string; STRIPE_PRICE_PROFESSIONAL?: string }

// The database table public.plans decides what a coach gets; a test keeps these and the landing page in step.
export const TIERS: { code: 'starter' | PaidPlan; name: string; pence: number; places: number }[] = [
  { code: 'starter', name: 'Starter', pence: 0, places: 5 },
  { code: 'professional', name: 'Pro', pence: 2500, places: 40 },
  { code: 'business', name: 'Elite', pence: 5000, places: 150 },
]
export const isPaidPlan = (v: unknown): v is PaidPlan => v === 'professional' || v === 'business'

// The prices on sale. The same price for both plans is a set-up mistake, so neither is offered.
export function planPrices(env: Prices): Partial<Record<PaidPlan, string>> {
  const { STRIPE_PRICE_PRO: pro, STRIPE_PRICE_ELITE: elite } = env
  if (pro && pro === elite) return {}
  return { ...(pro ? { professional: pro } : {}), ...(elite ? { business: elite } : {}) }
}

// Which plan a Stripe price pays for, including the earlier £39 price that is no longer sold.
export function planForPrice(env: Prices, price: string | null): PaidPlan | null {
  if (!price) return null
  const on = planPrices(env)
  if (price === on.professional) return 'professional'
  if (price === on.business) return 'business'
  return price === env.STRIPE_PRICE_PROFESSIONAL ? 'professional' : null
}

// How many clients would have to be archived before this plan fits.
export const tooManyClients = (places: number, active: number) => Math.max(0, active - places)

type Row = { status: string; provider_subscription_ref: string | null; price_ref: string | null; cancel_at_period_end: boolean }
export type PlanState = 'current' | 'change' | 'subscribe' | 'fix_payment' | 'renew_first' | 'unavailable'

export const hasPaidPlan = (r: Pick<Row, 'status' | 'provider_subscription_ref'>) =>
  !!r.provider_subscription_ref && ['active', 'past_due'].includes(r.status)

// What the coach can do about one paid plan right now.
export function planState(r: Row, plan: PaidPlan, env: Prices): PlanState {
  const price = planPrices(env)[plan]
  const paid = hasPaidPlan(r)
  if (paid && r.price_ref && r.price_ref === price) return 'current'
  if (!price) return 'unavailable'
  if (!paid) return 'subscribe'
  if (r.status === 'past_due') return 'fix_payment'
  return r.cancel_at_period_end ? 'renew_first' : 'change'
}
