'use server'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { env } from '@/lib/env'
import { stripe } from '@/lib/billing/stripe'

// Both actions act as the signed-in coach. Row-level security only shows the subscription row to the
// business owner (with a second factor), so reading it is the permission check.
type Result = { ok: true; url: string } | { ok: false; error: string }
const uuid = z.uuid()

async function ownerSubscription(ws: string) {
  const supabase = await userClient()
  const { data } = await supabase.from('workspace_subscriptions')
    .select('workspace_id, status, provider_customer_ref, provider_subscription_ref').eq('workspace_id', ws).maybeSingle()
  return { supabase, sub: data }
}

export async function startCheckout(workspaceId: string): Promise<Result> {
  const ws = uuid.safeParse(workspaceId)
  if (!ws.success) return { ok: false, error: "You don't have access to do that." }
  const e = env()
  const s = stripe()
  if (!s || !e.STRIPE_PRICE_PROFESSIONAL) return { ok: false, error: "Billing isn't set up yet." }
  const { supabase, sub } = await ownerSubscription(ws.data)
  if (!sub) return { ok: false, error: "You don't have access to do that." }
  const { data: on } = await supabase.rpc('checkout_on')
  if (on !== true) return { ok: false, error: 'Subscribing is paused for a short while. Please try again later.' }
  if (sub.provider_subscription_ref && ['active', 'past_due'].includes(sub.status))
    return { ok: false, error: 'You already have a subscription. Use "Manage billing" instead.' }
  const { data: claims } = await supabase.auth.getClaims()
  const email = typeof claims?.claims?.email === 'string' ? claims.claims.email : undefined
  const back = `${e.APP_ORIGIN}/coach/${ws.data}/billing`
  try {
    const session = await s.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: e.STRIPE_PRICE_PROFESSIONAL, quantity: 1 }],
      client_reference_id: ws.data,
      subscription_data: { metadata: { workspace_id: ws.data } },
      ...(sub.provider_customer_ref ? { customer: sub.provider_customer_ref } : { customer_email: email }),
      success_url: `${back}?checkout=returned`,
      cancel_url: `${back}?checkout=cancelled`,
    })
    if (!session.url) return { ok: false, error: 'We could not start checkout. Please try again.' }
    return { ok: true, url: session.url }
  } catch (err) {
    const se = err as { type?: string; code?: string; param?: string; statusCode?: number }
    // Stripe's code and param name the problem (for example resource_missing on line_items[0][price])
    // without carrying any card, key or customer details.
    console.error('checkout start failed', { type: se?.type ?? 'unknown', code: se?.code, param: se?.param, status: se?.statusCode })
    return { ok: false, error: 'We could not start checkout. Please try again.' }
  }
}

export async function openBillingPortal(workspaceId: string): Promise<Result> {
  const ws = uuid.safeParse(workspaceId)
  if (!ws.success) return { ok: false, error: "You don't have access to do that." }
  const s = stripe()
  if (!s) return { ok: false, error: "Billing isn't set up yet." }
  const { sub } = await ownerSubscription(ws.data)
  // The customer comes from our database for this owner's business, never from the browser.
  if (!sub?.provider_customer_ref) return { ok: false, error: "There's no billing account for this business yet." }
  try {
    const portal = await s.billingPortal.sessions.create({
      customer: sub.provider_customer_ref, return_url: `${env().APP_ORIGIN}/coach/${ws.data}/billing`,
    })
    return { ok: true, url: portal.url }
  } catch (err) {
    const se = err as { type?: string; code?: string; param?: string; statusCode?: number }
    console.error('portal start failed', { type: se?.type ?? 'unknown', code: se?.code, param: se?.param, status: se?.statusCode })
    return { ok: false, error: 'We could not open billing just now. Please try again.' }
  }
}
