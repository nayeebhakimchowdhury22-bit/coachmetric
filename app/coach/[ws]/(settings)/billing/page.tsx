import { loadCoach } from '@/lib/app/context'
import { env } from '@/lib/env'
import { stripe } from '@/lib/billing/stripe'
import { hasPaidPlan, planPrices, planState, tooManyClients, type PaidPlan } from '@/lib/billing/plans'
import { CONTACT } from '@/lib/legal'
import { BillingButton } from './BillingButton'

export const dynamic = 'force-dynamic'

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
const pounds = (pence: number) => (pence ? `£${(pence / 100).toFixed(0)} a month` : 'Free')
const ENTERPRISE = `mailto:${CONTACT}?subject=${encodeURIComponent('CoachMetric Enterprise plan')}`

export default async function Billing({ params, searchParams }: {
  params: Promise<{ ws: string }>; searchParams: Promise<{ checkout?: string; chose?: string }>
}) {
  const { ws } = await params
  const { checkout, chose } = await searchParams
  const { supabase } = await loadCoach(ws)
  const [{ data: sub }, { data: plans }, { count }] = await Promise.all([
    supabase.from('workspace_subscriptions')
      .select('plan, status, current_period_end, cancel_at_period_end, grace_until, provider_customer_ref, provider_subscription_ref, price_ref')
      .eq('workspace_id', ws).maybeSingle(),
    supabase.from('plans').select('code, name, monthly_price_pence, client_places').eq('enabled', true).order('client_places'),
    supabase.from('client_profiles').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('archived_at', null),
  ])
  const mine = plans?.find((p) => p.code === sub?.plan)
  if (!sub || !plans || !mine || count === null) throw new Error('load_failed')
  const e = env()
  const paid = hasPaidPlan(sub)
  const trial = sub.status === 'trialing'
  const ready = !!stripe() && Object.keys(planPrices(e)).length > 0
  const chosen = plans.find((p) => p.code === chose)
  const arrived = !!chosen && paid && planState(sub, chosen.code as PaidPlan, e) === 'current'
  const oldPrice = paid && !!sub.price_ref && sub.price_ref === e.STRIPE_PRICE_PROFESSIONAL && sub.price_ref !== e.STRIPE_PRICE_PRO

  return (
    <>
      <h2 className="sechead">Billing</h2>
      {e.STRIPE_MODE === 'test' && <p className="card notice">Test mode: no real payments are taken. Use Stripe’s test card 4242 4242 4242 4242.</p>}
      {chosen && (
        <p className="card notice" role="status">{arrived
          ? `You’re on ${chosen.name}, with places for ${chosen.client_places} clients.`
          : `Thanks. We’re confirming ${chosen.name} with Stripe; this page updates when it’s done. Refresh in a moment.`}</p>
      )}
      {checkout === 'cancelled' && <p className="card notice" role="status">Checkout was cancelled. Nothing was charged.</p>}

      <div className="card">
        <h3>{trial ? `You’re on a free trial of ${mine.name}` : `You’re on ${mine.name}`}</h3>
        <p>{count} of {mine.client_places} active client places used.</p>
        {trial && <p>Nothing is charged until you choose a plan below.</p>}
        {sub.status === 'active' && !paid && count > mine.client_places && (
          <p>You have more clients than {mine.name} holds. They can all keep using CoachMetric; to add anyone new, choose a bigger plan.</p>
        )}
        {paid && sub.status === 'active' && !sub.cancel_at_period_end && <p>Active. Renews on {fmt(sub.current_period_end)}.</p>}
        {paid && sub.status === 'active' && sub.cancel_at_period_end && (
          <p>Cancelled. You keep {mine.name} until {fmt(sub.current_period_end)}, then move to free Starter.</p>
        )}
        {oldPrice && <p>You’re paying the earlier Professional price. Switch below to move to the current one.</p>}
        {sub.status === 'past_due' && (
          <p><strong>Your last payment failed.</strong> Your clients can keep using CoachMetric, but you can’t add new clients
            until it’s fixed. Please update your card by {fmt(sub.grace_until)}.</p>
        )}
        {sub.status === 'canceled' && <p>Your subscription has ended. Your clients’ records stay available. Choose a plan to add clients.</p>}
        {sub.provider_customer_ref && stripe() && <BillingButton ws={ws} kind="portal" label="Manage billing" secondary />}
      </div>

      <h3>Plans</h3>
      <p>Every plan has every feature. They differ only by how many active clients you can have. Your clients never pay.</p>
      {!ready && <p className="empty">Subscribing isn’t switched on for this site yet.</p>}
      <ul className="billplans">
        {plans.map((p) => {
          const over = tooManyClients(p.client_places, count)
          const state = p.code === 'starter' ? null : planState(sub, p.code as PaidPlan, e)
          const current = state ? state === 'current' : !paid && sub.plan === 'starter'
          const bigger = p.client_places > mine.client_places
          return (
            <li key={p.code} className="card" aria-current={current ? 'true' : undefined}>
              <h4>{p.name} {current && <span className="pill">Your plan</span>}</h4>
              <p className="billprice">{pounds(p.monthly_price_pence)}</p>
              <p>Up to {p.client_places} active clients.</p>
              {!state && paid && <p className="small muted">To move to {p.name}, cancel in “Manage billing”. You keep {mine.name} until the end of the month you’ve paid for.</p>}
              {state && !current && over > 0 && <p className="small muted">You have {count} active clients. Archive {over} to choose this plan.</p>}
              {ready && over === 0 && state === 'subscribe' && <BillingButton ws={ws} kind="checkout" plan={p.code} askWhere={e.STRIPE_OVERSEAS === 'on'} label={`Subscribe to ${p.name}`} />}
              {ready && over === 0 && state === 'change' && (
                <>
                  <BillingButton ws={ws} kind="change" plan={p.code} label={`Switch to ${p.name}`} />
                  <p className="small muted">{bigger ? 'Starts straight away. You pay the difference for the rest of this month.'
                    : 'Starts straight away. What you’ve already paid is credited to your next bills.'}</p>
                </>
              )}
              {state === 'fix_payment' && <p className="small muted">Fix your last payment in “Manage billing” before switching.</p>}
              {state === 'renew_first' && <p className="small muted">Your plan is set to end. Renew it in “Manage billing” to switch.</p>}
            </li>
          )
        })}
        <li className="card">
          <h4>Enterprise</h4>
          <p className="billprice">Let’s talk</p>
          <p>More than {plans[plans.length - 1]!.client_places} active clients.</p>
          <a className="btn secondary" href={ENTERPRISE}>Get in touch</a>
        </li>
      </ul>
      <p className="small muted">Payments are handled by Stripe. CoachMetric never sees your card details and sends no client
        information to Stripe.</p>
    </>
  )
}
