'use client'
import { useState, useTransition } from 'react'
import { setEmailReminders, setEmailUpdates } from '@/app/actions/email'

export function EmailReminders({ initial, label, hint, plain, kind = 'reminders' }: { initial: boolean; label: string; hint: string; plain?: boolean; kind?: 'reminders' | 'updates' }) {
  const [on, setOn] = useState(initial)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <div className={plain ? undefined : 'card'}>
      <label className="check">
        <input type="checkbox" checked={on} disabled={pending} onChange={(e) => {
          const next = e.target.checked
          setOn(next)
          setMsg(null)
          start(async () => {
            try {
              const r = await (kind === 'updates' ? setEmailUpdates : setEmailReminders)(next)
              if (r.ok) setMsg('Saved.'); else { setOn(!next); setMsg(r.error ?? null) }
            } catch { setOn(!next); setMsg("We couldn't save that. Try again.") }
          })
        }} />
        <span><strong>{label}</strong><span className="small muted" style={{ display: 'block' }}>{hint}</span></span>
      </label>
      <p role="status" aria-live="polite">{msg}</p>
    </div>
  )
}
