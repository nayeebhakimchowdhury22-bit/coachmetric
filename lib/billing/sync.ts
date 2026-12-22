// Stripe webhook handling (P09). Pure logic with injected dependencies, so it can be tested
// without network access. The signature is checked before this runs (see the route).
import type Stripe from 'stripe'

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>

export type Deps = {
  rpc: Rpc
  token: string
  live?: boolean // STRIPE_MODE=live
  planForPrice: (price: string | null) => string | null
  retrieveSubscription: (id: string) => Promise<Stripe.Subscription>
}

// Events that can change what a business is entitled to. Everything else is acknowledged and ignored.
export const HANDLED = new Set([
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.payment_action_required',
])

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === 'string' ? v : v?.id ?? null)

// Finds the subscription an event is about.
export function subscriptionIdOf(event: Stripe.Event): string | null {
  const o = event.data.object as unknown as Record<string, unknown>
  if (event.type.startsWith('customer.subscription.')) return (o.id as string) ?? null
  if (event.type === 'checkout.session.completed') return idOf(o.subscription as string | { id: string } | null)
  if (event.type.startsWith('invoice.')) {
    // Newer API versions put it under parent.subscription_details; older ones at the top level.
    const parent = o.parent as { subscription_details?: { subscription?: string | { id: string } } } | undefined
    return idOf(parent?.subscription_details?.subscription ?? (o.subscription as string | { id: string } | null))
  }
  return null
}

export async function handleStripeEvent(event: Stripe.Event, deps: Deps): Promise<{ status: number; outcome: string }> {
  // Test and live never mix: an event from the other mode is refused before it touches the database.
  if (event.livemode !== (deps.live ?? false)) return { status: 400, outcome: event.livemode ? 'live_event_refused' : 'test_event_refused' }

  const begin = await deps.rpc('billing_begin_event', { token: deps.token, event_id: event.id, event_type: event.type })
  if (begin.error) return { status: 500, outcome: 'begin_failed' }
  if (begin.data === 'done') return { status: 200, outcome: 'duplicate' }

  const finish = async (outcome: string, ws: string | null = null) => {
    const r = await deps.rpc('billing_finish_event', { token: deps.token, event_id: event.id, outcome, ws })
    return r.error ? { status: 500, outcome: 'finish_failed' } : { status: 200, outcome }
  }

  if (!HANDLED.has(event.type)) return finish('ignored')
  const subId = subscriptionIdOf(event)
  if (!subId) return finish('no_subscription')

  // Always use Stripe's current state, not the event's snapshot: this makes late or
  // out-of-order deliveries harmless.
  let sub: Stripe.Subscription
  try {
    sub = await deps.retrieveSubscription(subId)
  } catch {
    return { status: 500, outcome: 'stripe_unavailable' } // Stripe retries the event later
  }
  const customer = idOf(sub.customer)
  let ws = typeof sub.metadata?.workspace_id === 'string' ? sub.metadata.workspace_id : null
  if (!ws && customer) {
    const r = await deps.rpc('billing_workspace_for_customer', { token: deps.token, customer })
    if (r.error) return { status: 500, outcome: 'lookup_failed' }
    ws = (r.data as string | null) ?? null
  }
  if (!ws || !/^[0-9a-f-]{36}$/.test(ws)) return finish('unknown_workspace')

  const item = sub.items?.data?.[0]
  const periodEnd = item?.current_period_end ? new Date(item.current_period_end * 1000).toISOString() : null
  const price = item?.price?.id ?? null
  const r = await deps.rpc('billing_sync_plan', {
    token: deps.token, ws, customer, subscription: sub.id, status: sub.status,
    price, period_end: periodEnd, cancel_at_end: sub.cancel_at_period_end ?? false,
    plan_code: deps.planForPrice(price),
  })
  if (r.error) return { status: 500, outcome: 'sync_failed' }
  return finish(String(r.data), ws)
}
