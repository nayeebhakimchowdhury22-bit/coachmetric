'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { removeCustomForm, withdrawForm } from '@/app/actions/forms'
import { toast } from '@/lib/toast'

// Takes back a form a client hasn't answered.
export function Withdraw({ ws, request, name }: { ws: string; request: string; name: string }) {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <>
      <button type="button" className="link" disabled={pending} aria-label={`Withdraw the form from ${name}`} onClick={() => start(async () => {
        const r = await withdrawForm(ws, request).catch(() => ({ ok: false as const, error: 'Check your connection and try again.' }))
        if (!r.ok) return setMsg(r.error)
        toast('Form withdrawn'); router.refresh()
      })}>Withdraw</button>
      {msg ? <span role="alert" className="small">{msg}</span> : null}
    </>
  )
}

export function RemoveForm({ ws, form, name }: { ws: string; form: string; name: string }) {
  const router = useRouter()
  const [ask, setAsk] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!ask) return <button type="button" className="link" onClick={() => setAsk(true)}>Remove this form</button>
  return (
    <div role="group" aria-label={`Remove ${name}`}>
      <p style={{ margin: '0 0 8px' }}>Remove “{name}”? Clients who haven’t answered won’t see it any more. Answers you already have stay on each client’s profile.</p>
      <div className="row">
        <button type="button" className="btn small" disabled={pending} onClick={() => start(async () => {
          const r = await removeCustomForm(ws, form).catch(() => ({ ok: false as const, error: 'Check your connection and try again.' }))
          if (!r.ok) return setMsg(r.error)
          toast('Form removed'); router.push(`/coach/${ws}/forms`)
        })}>{pending ? 'Removing…' : 'Remove form'}</button>
        <button type="button" className="btn small secondary" disabled={pending} onClick={() => setAsk(false)}>Keep it</button>
      </div>
      <p role="alert">{msg}</p>
    </div>
  )
}
