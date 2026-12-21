'use client'
import { useState, useTransition } from 'react'
import { startCheckout, changePlan, openBillingPortal } from '@/app/actions/billing'

type Props = { ws: string; label: string; secondary?: boolean } & ({ kind: 'portal' } | { kind: 'checkout' | 'change'; plan: string })

// Goes to a Stripe-hosted page. Card details are only ever entered on Stripe's own site.
export function BillingButton(props: Props) {
  const { ws, label, secondary } = props
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <>
      <button className={`btn${secondary ? ' secondary' : ''}`} disabled={pending} onClick={() => start(async () => {
        setMsg(null)
        try {
          const r = props.kind === 'portal' ? await openBillingPortal(ws)
            : props.kind === 'change' ? await changePlan(ws, props.plan) : await startCheckout(ws, props.plan)
          if (r.ok) window.location.assign(r.url)
          else setMsg(r.error)
        } catch { setMsg('Something went wrong. Please try again.') }
      })}>{pending ? 'Opening…' : label}</button>
      <p role="status" aria-live="polite">{msg}</p>
    </>
  )
}
