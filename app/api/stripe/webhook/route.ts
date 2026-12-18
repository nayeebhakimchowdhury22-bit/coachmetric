import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { handleStripeEvent } from '@/lib/billing/sync'

// Stripe calls this. Nothing is trusted until the signature over the raw body checks out.
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const e = env()
  if (!e.STRIPE_SECRET_KEY || !e.STRIPE_WEBHOOK_SECRET || !e.CRON_SECRET)
    return Response.json({ error: 'not_configured' }, { status: 503 })
  const raw = await request.text()
  const signature = request.headers.get('stripe-signature')
  const client = new Stripe(e.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, timeout: 10000 })
  let event: Stripe.Event
  try {
    event = client.webhooks.constructEvent(raw, signature ?? '', e.STRIPE_WEBHOOK_SECRET)
  } catch {
    return Response.json({ error: 'bad_signature' }, { status: 400 })
  }
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const result = await handleStripeEvent(event, {
    rpc: async (fn, args) => await db.rpc(fn, args),
    token: e.CRON_SECRET,
    allowedPrice: e.STRIPE_PRICE_PROFESSIONAL,
    retrieveSubscription: (id) => client.subscriptions.retrieve(id),
  })
  // Event type and outcome only: no customer, amount or address.
  console.info('stripe webhook', { type: event.type, outcome: result.outcome })
  return Response.json({ outcome: result.outcome }, { status: result.status })
}
