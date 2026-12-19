import { loadCoach } from '@/lib/app/context'
import { billingConfigured } from '@/lib/billing/stripe'
import { BillingButton } from './BillingButton'

export const dynamic = 'force-dynamic'

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '')

export default async function Billing({ params, searchParams }: {
  params: Promise<{ ws: string }>; searchParams: Promise<{ checkout?: string }>
}) {
  const { ws } = await params
  const { checkout } = await searchParams
  const { supabase } = await loadCoach(ws)
  const [{ data: sub }, { data: plan }, { count: used }] = await Promise.all([
    supabase.from('workspace_subscriptions')
      .select('status, current_period_end, cancel_at_period_end, grace_until, provider_customer_ref, provider_subscription_ref')
      .eq('workspace_id', ws).maybeSingle(),
    supabase.from('plans').select('name, monthly_price_pence, client_places').eq('code', 'professional').maybeSingle(),
    supabase.from('client_profiles').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('archived_at', null),
  ])
  if (!sub || !plan) throw new Error('load_failed')
  const price = `£${(plan.monthly_price_pence / 100).toFixed(0)} a month`
  const paid = sub.provider_subscription_ref && ['active', 'past_due'].includes(sub.status)
  const ready = billingConfigured()

  return (
    <>
      <h2 className="sechead">Billing</h2>
      <p className="card notice">Test mode: no real payments are taken. Use Stripe's test card 4242 4242 4242 4242.</p>
      {checkout === 'returned' && !paid && (
        <p className="card notice" role="status">Thanks. We're confirming your payment with Stripe; this page updates when it's done. Refresh in a moment.</p>
      )}
      {checkout === 'cancelled' && <p className="card notice" role="status">Checkout was cancelled. Nothing was charged.</p>}

      <div className="card">
        <h2>{plan.name} plan, {price}</h2>
        <p>Up to {plan.client_places} active clients. You have {used ?? 0}.</p>
        {sub.status === 'trialing' && <p>You're on pilot access. Subscribe to keep going after the pilot.</p>}
        {sub.status === 'active' && !sub.cancel_at_period_end && <p>Active. Renews on {fmt(sub.current_period_end)}.</p>}
        {sub.status === 'active' && sub.cancel_at_period_end && <p>Cancelled. Access continues until {fmt(sub.current_period_end)}.</p>}
        {sub.status === 'incomplete' && <p>Your first payment isn't finished. Open billing to complete it.</p>}
        {sub.status === 'past_due' && (
          <p><strong>Your last payment failed.</strong> Your clients can keep using CoachMetric, but you can't add new clients
            until it's fixed. Please update your card by {fmt(sub.grace_until)}.</p>
        )}
        {sub.status === 'canceled' && <p>Your subscription has ended. Your clients' records stay available. Subscribe again to add clients.</p>}
      </div>

      {!ready ? <p className="empty">Billing isn't switched on for this site yet.</p> : (
        <>
          {!paid && <BillingButton ws={ws} kind="checkout" label={`Subscribe, ${price}`} />}
          {sub.provider_customer_ref && <BillingButton ws={ws} kind="portal" label="Manage billing" />}
          <p className="small muted">Payments are handled by Stripe. CoachMetric never sees your card details and sends no client
            information to Stripe.</p>
        </>
      )}
    </>
  )
}
