'use client'
import { useState, useTransition } from 'react'
import { startCheckout, openBillingPortal } from '@/app/actions/billing'

// Goes to a Stripe-hosted page. Card details are only ever entered on Stripe's own site.
export function BillingButton({ ws, kind, label }: { ws: string; kind: 'checkout' | 'portal'; label: string }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <>
      <button className="btn" disabled={pending} onClick={() => start(async () => {
        setMsg(null)
        try {
          const r = kind === 'checkout' ? await startCheckout(ws) : await openBillingPortal(ws)
          if (r.ok) window.location.assign(r.url)
          else setMsg(r.error)
        } catch { setMsg('Something went wrong. Please try again.') }
      })}>{pending ? 'Opening…' : label}</button>
      <p role="status" aria-live="polite">{msg}</p>
    </>
  )
}
