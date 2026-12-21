'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { actOnSignal, checkRoster, checkClient } from '@/app/actions/ai'

// Snooze, dismiss or mark one signal reviewed. None of these touches the check-in or anything the client sees.
export function SignalActions({ ws, id, today, label }: { ws: string; id: string; today: string; label: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  const week = (() => { const [y, m, d] = today.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1, d! + 7)).toISOString().slice(0, 10) })()
  const act = (a: 'snooze' | 'dismiss' | 'reviewed') => start(async () => {
    const r = await actOnSignal(ws, id, a, a === 'snooze' ? week : null)
    if (!r.ok) setMsg(r.error); else router.refresh()
  })
  return (
    <span className="airow">
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => act('reviewed')} aria-label={`Mark reviewed: ${label}`}>Reviewed</button>
      <button type="button" className="btn small quiet" disabled={pending} onClick={() => act('snooze')} aria-label={`Snooze for a week: ${label}`}>Snooze 7 days</button>
      <button type="button" className="btn small quiet" disabled={pending} onClick={() => act('dismiss')} aria-label={`Dismiss: ${label}`}>Dismiss</button>
      {msg ? <span className="small" role="alert">{msg}</span> : null}
    </span>
  )
}

// Runs the rules now for every active client (or one), then reloads the list.
export function CheckNow({ ws, clientId, label = 'Check now' }: { ws: string; clientId?: string; label?: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <span className="airow">
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => start(async () => {
        const r = clientId ? await checkClient(ws, clientId) : await checkRoster(ws)
        if (!r.ok) { setMsg(r.error); return }
        setMsg('clients' in r ? `Checked ${r.clients} client${r.clients === 1 ? '' : 's'}.` : 'Checked.')
        router.refresh()
      })}>{pending ? 'Checking…' : label}</button>
      {msg ? <span className="small muted" aria-live="polite">{msg}</span> : null}
    </span>
  )
}
