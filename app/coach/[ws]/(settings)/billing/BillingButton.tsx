'use client'
import { useState, useTransition } from 'react'
import { startCheckout, changePlan, openBillingPortal } from '@/app/actions/billing'

type Props = { ws: string; label: string; secondary?: boolean } & (
  { kind: 'portal' } | { kind: 'change'; plan: string } | { kind: 'checkout'; plan: string; askWhere?: boolean })

// Goes to a Stripe-hosted page. Card details are only ever entered on Stripe's own site.
export function BillingButton(props: Props) {
  const { ws, label, secondary } = props
  const [msg, setMsg] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [pending, start] = useTransition()
  const go = (based?: 'uk' | 'abroad') => start(async () => {
    setMsg(null)
    try {
      const r = props.kind === 'portal' ? await openBillingPortal(ws)
        : props.kind === 'change' ? await changePlan(ws, props.plan) : await startCheckout(ws, props.plan, based)
      if (r.ok) window.location.assign(r.url)
      else setMsg(r.error)
    } catch { setMsg('Something went wrong. Please try again.') }
  })
  return (
    <>
      {asking ? (
        <div role="group" aria-label="Where is your business based?">
          <p>Where is your business based?</p>
          <div className="row">
            <button className="btn" autoFocus disabled={pending} onClick={() => go('uk')}>United Kingdom</button>
            <button className="btn secondary" disabled={pending} onClick={() => go('abroad')}>Outside the UK</button>
          </div>
          <p className="small muted">Outside the UK, Stripe sells the plan for us. It shows any VAT or sales tax before you pay.</p>
        </div>
      ) : (
        <button className={`btn${secondary ? ' secondary' : ''}`} disabled={pending}
          onClick={() => (props.kind === 'checkout' && props.askWhere ? setAsking(true) : go())}>{pending ? 'Opening…' : label}</button>
      )}
      <p role="status" aria-live="polite">{asking && pending ? 'Opening…' : msg}</p>
    </>
  )
}
