'use client'
import { useState, useTransition } from 'react'
import { setMetricEnabled } from '@/app/actions/client'

export function Toggles({ ws, items }: { ws: string; items: { key: string; label: string; hint: string; enabled: boolean }[] }) {
  const [state, setState] = useState(Object.fromEntries(items.map((i) => [i.key, i.enabled])))
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <div className="card">
      {items.map((i) => (
        <label className="check" key={i.key}>
          <input type="checkbox" checked={state[i.key]} disabled={pending} onChange={(e) => {
            const on = e.target.checked
            setMsg(null)
            setState((s) => ({ ...s, [i.key]: on }))
            const undo = () => setState((s) => ({ ...s, [i.key]: !on }))
            start(async () => {
              try {
                const r = await setMetricEnabled(ws, i.key, on)
                if (r.ok) setMsg('Saved.'); else { undo(); setMsg(r.error ?? null) }
              } catch { undo(); setMsg("We couldn't save that. Try again.") }
            })
          }} />
          <span><strong>{i.label}</strong><span className="small muted" style={{ display: 'block' }}>{i.hint}</span></span>
        </label>
      ))}
      <p role="status" aria-live="polite">{msg}</p>
    </div>
  )
}
