'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { decideSkip } from '@/app/actions/coaching'

export function SkipDecision({ ws, id, name }: { ws: string; id: string; name: string }) {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const go = (approve: boolean) => start(async () => {
    setMsg(null)
    try {
      const r = await decideSkip(ws, id, approve)
      if (!r.ok) setMsg(r.error)
      router.refresh()
    } catch { setMsg("We couldn't save that. Check your connection and try again.") }
  })
  return (
    <span className="row" style={{ gap: 8 }}>
      <button className="btn small" type="button" disabled={pending} onClick={() => go(true)} aria-label={`Approve skip for ${name}`}>Approve</button>
      <button className="btn small secondary" type="button" disabled={pending} onClick={() => go(false)} aria-label={`Decline skip for ${name}`}>Decline</button>
      {msg ? <span role="alert" className="small">{msg}</span> : null}
    </span>
  )
}
