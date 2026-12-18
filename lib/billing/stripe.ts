import 'server-only'
import Stripe from 'stripe'
import { env } from '@/lib/env'

// Server-only Stripe client. The environment check already refuses anything but a test key.
export function stripe(): Stripe | null {
  const key = env().STRIPE_SECRET_KEY
  if (!key) return null
  return new Stripe(key, { maxNetworkRetries: 2, timeout: 10000 })
}

export function billingConfigured(): boolean {
  const e = env()
  return !!(e.STRIPE_SECRET_KEY && e.STRIPE_PRICE_PROFESSIONAL)
}
