'use server'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { env } from '@/lib/env'
import { stripe } from '@/lib/billing/stripe'
import { checkoutParams, isBased } from '@/lib/billing/checkout'
import { hasPaidPlan, isPaidPlan, planPrices, planState, tooManyClients, type PaidPlan } from '@/lib/billing/plans'
import { manageConfiguration, switchConfiguration } from '@/lib/billing/portal'

// Every action here acts as the signed-in coach. Row-level security only shows the subscription row to the
// business owner, so reading it is the permission check.
type Result = { ok: true; url: string } | { ok: false; error: string }
const uuid = z.uuid()

async function ownerSubscription(ws: string) {
  const supabase = await userClient()
  const { data } = await supabase.from('workspace_subscriptions')
    .select('workspace_id, status, provider_customer_ref, provider_subscription_ref, price_ref, cancel_at_period_end').eq('workspace_id', ws).maybeSingle()
  return { supabase, sub: data }
}

// Stripe's error text names the problem (for example a missing business name) but can echo an email
// address back, so emails are masked and the text is cut short before it is logged.
function stripeErrorLog(err: unknown) {
  const se = err as { type?: string; code?: string; param?: string; statusCode?: number; message?: string }
  const message = typeof se?.message === 'string'
    ? se.message.replace(/[^\s@'"]+@[^\s@'"]+/g, '[email]').slice(0, 300) : undefined
  return { type: se?.type ?? 'unknown', code: se?.code, param: se?.param, status: se?.statusCode, message }
}

// Why this plan can't be chosen right now, or null when it can: subscribing paused, or too many clients for it.
async function planBlocked(supabase: Awaited<ReturnType<typeof userClient>>, ws: string, plan: PaidPlan): Promise<string | null> {
  const [on, target, clients] = await Promise.all([
    supabase.rpc('checkout_on'),
    supabase.from('plans').select('name, client_places').eq('code', plan).eq('enabled', true).maybeSingle(),
    supabase.from('client_profiles').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('archived_at', null),
  ])
  if (on.data !== true) return 'Changing plans is paused for a short while. Please try again later.'
  if (!target.data || clients.count === null) return 'We could not check your plan. Please try again.'
  const over = tooManyClients(target.data.client_places, clients.count)
  return over ? `${target.data.name} holds ${target.data.client_places} active clients and you have ${clients.count}. Archive ${over} first, or choose a bigger plan.` : null
}

// `based` is where the coach says their business is. It is only asked, and only counts, while overseas sales
// through Stripe are switched on (STRIPE_OVERSEAS); otherwise every sale is the ordinary UK one.
export async function startCheckout(workspaceId: string, plan: string, based?: string): Promise<Result> {
  const ws = uuid.safeParse(workspaceId)
  if (!ws.success || !isPaidPlan(plan)) return { ok: false, error: "You don't have access to do that." }
  const e = env()
  const s = stripe()
  const price = planPrices(e)[plan]
  if (!s || !price) return { ok: false, error: "Billing isn't set up yet." }
  const where = e.STRIPE_OVERSEAS === 'on' ? based : 'uk'
  if (!isBased(where)) return { ok: false, error: 'Tell us where your business is based first.' }
  const { supabase, sub } = await ownerSubscription(ws.data)
  if (!sub) return { ok: false, error: "You don't have access to do that." }
  if (hasPaidPlan(sub)) return { ok: false, error: 'You already have a subscription. Reload the page to switch plan.' }
  const blocked = await planBlocked(supabase, ws.data, plan)
  if (blocked) return { ok: false, error: blocked }
  const { data: claims } = await supabase.auth.getClaims()
  const email = typeof claims?.claims?.email === 'string' ? claims.claims.email : undefined
  const back = `${e.APP_ORIGIN}/coach/${ws.data}/billing`
  try {
    const session = await s.checkout.sessions.create(checkoutParams({
      based: where, price, workspace: ws.data, back, plan, customer: sub.provider_customer_ref, email,
    }))
    if (!session.url) return { ok: false, error: 'We could not start checkout. Please try again.' }
    return { ok: true, url: session.url }
  } catch (err) {
    console.error('checkout start failed', stripeErrorLog(err))
    return { ok: false, error: 'We could not start checkout. Please try again.' }
  }
}

// Switching between Pro and Elite. Stripe's own page shows what is due now or credited, takes any bank
// check the card needs, and makes the change; our webhook then moves the places. Nothing changes here.
export async function changePlan(workspaceId: string, plan: string): Promise<Result> {
  const ws = uuid.safeParse(workspaceId)
  if (!ws.success || !isPaidPlan(plan)) return { ok: false, error: "You don't have access to do that." }
  const e = env()
  const s = stripe()
  const prices = planPrices(e)
  const price = prices[plan]
  if (!s || !price) return { ok: false, error: "Billing isn't set up yet." }
  const { supabase, sub } = await ownerSubscription(ws.data)
  if (!sub?.provider_customer_ref || !sub.provider_subscription_ref) return { ok: false, error: "You don't have a paid plan to switch yet." }
  const state = planState(sub, plan, e)
  if (state === 'current') return { ok: false, error: "You're already on this plan." }
  if (state === 'fix_payment') return { ok: false, error: 'Your last payment failed. Update your card in "Manage billing" first.' }
  if (state === 'renew_first') return { ok: false, error: 'Your plan is set to end. Renew it in "Manage billing" first, then switch.' }
  if (state !== 'change') return { ok: false, error: "You don't have a paid plan to switch yet." }
  const blocked = await planBlocked(supabase, ws.data, plan)
  if (blocked) return { ok: false, error: blocked }
  const back = `${e.APP_ORIGIN}/coach/${ws.data}/billing`
  try {
    const [held, configuration] = await Promise.all([
      s.subscriptions.retrieve(sub.provider_subscription_ref),
      switchConfiguration(s, Object.values(prices)),
    ])
    const item = held.items.data[0]
    if (!item) throw new Error('subscription has no item')
    const portal = await s.billingPortal.sessions.create({
      customer: sub.provider_customer_ref, configuration, return_url: back,
      flow_data: {
        type: 'subscription_update_confirm',
        subscription_update_confirm: { subscription: held.id, items: [{ id: item.id, price, quantity: 1 }] },
        after_completion: { type: 'redirect', redirect: { return_url: `${back}?chose=${plan}` } },
      },
    })
    return { ok: true, url: portal.url }
  } catch (err) {
    console.error('plan change failed', stripeErrorLog(err))
    return { ok: false, error: 'We could not open the plan change. Please try again.' }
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
      customer: sub.provider_customer_ref, configuration: await manageConfiguration(s), return_url: `${env().APP_ORIGIN}/coach/${ws.data}/billing`,
    })
    return { ok: true, url: portal.url }
  } catch (err) {
    console.error('portal start failed', stripeErrorLog(err))
    return { ok: false, error: 'We could not open billing just now. Please try again.' }
  }
}
