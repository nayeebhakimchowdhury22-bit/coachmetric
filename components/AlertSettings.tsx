'use client'
import { useState, useTransition } from 'react'
import { setAlertMute } from '@/app/actions/alerts'
import { KINDS } from '@/lib/app/alerts'

// Per-person choice of which alerts appear. Each change saves straight away and says so.
export function AlertSettings({ ws, kinds, muted }: { ws: string; kinds: string[]; muted: string[] }) {
  const [off, setOff] = useState(new Set(muted))
  const [msg, setMsg] = useState('')
  const [pending, start] = useTransition()
  return (
    <details className="card alertprefs">
      <summary>Choose which alerts appear</summary>
      <p className="small muted">Turning one off stops new alerts of that kind for you only. Alerts already here stay.</p>
      {kinds.map((k) => (
        <label key={k} className="check">
          <input type="checkbox" checked={!off.has(k)} aria-busy={pending} onChange={(e) => {
            const on = e.target.checked
            // Shown straight away; put back if the save fails.
            const flip = (show: boolean) => setOff((s) => { const n = new Set(s); if (show) n.delete(k); else n.add(k); return n })
            flip(on)
            setMsg('Saving…')
            start(async () => {
              const r = await setAlertMute(ws, k, !on).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }))
              if (r.ok) setMsg(`Saved: ${KINDS[k]!.setting.toLowerCase()} ${on ? 'will' : "won't"} show an alert.`)
              else { flip(!on); setMsg(`Not saved: ${r.error}`) }
            })
          }} />
          {KINDS[k]!.setting}
        </label>
      ))}
      <p role="status" aria-live="polite" className="small muted">{msg}</p>
    </details>
  )
}
