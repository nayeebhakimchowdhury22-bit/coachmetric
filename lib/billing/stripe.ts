import 'server-only'
import Stripe from 'stripe'
import { env } from '@/lib/env'

// Server-only Stripe client. The environment check already refuses a key that doesn't match STRIPE_MODE.
export function stripe(): Stripe | null {
  const e = env()
  if (!e.STRIPE_SECRET_KEY) return null
  const base = e.STRIPE_API_BASE ? new URL(e.STRIPE_API_BASE) : null // local tests only
  return new Stripe(e.STRIPE_SECRET_KEY, {
    maxNetworkRetries: 2, timeout: 10000,
    ...(base ? { host: base.hostname, port: base.port, protocol: 'http' as const } : {}),
  })
}
