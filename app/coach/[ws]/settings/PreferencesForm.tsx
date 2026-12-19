'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { savePreferences } from '@/app/actions/settings'

export function PreferencesForm({ ws, units }: { ws: string; units: 'metric' | 'imperial' }) {
  const router = useRouter()
  const [v, setV] = useState(units)
  const [saved, setSaved] = useState(units)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      setMsg(null)
      start(async () => {
        const r = await savePreferences(ws, v).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }))
        if (r.ok) { setSaved(v); setMsg({ ok: true, text: 'Preferences saved.' }); router.refresh() }
        else setMsg({ ok: false, text: r.error })
      })
    }}>
      <fieldset>
        <legend>Units</legend>
        <label className="check"><input type="radio" name="units" value="metric" checked={v === 'metric'} onChange={() => setV('metric')} /> Metric (kg)</label>
        <label className="check"><input type="radio" name="units" value="imperial" checked={v === 'imperial'} onChange={() => setV('imperial')} /> Imperial (lb)</label>
      </fieldset>
      <p className="small muted">Used on your clients&apos; screens and as the starting unit for loads in new programmes. Saved values are kept as they are and only shown in the new unit.</p>
      <button className="btn" type="submit" disabled={pending || v === saved}>{pending ? 'Saving…' : 'Save preferences'}</button>
      <p role="status" aria-live="polite" className={msg && !msg.ok ? 'error' : 'small muted'}>{msg?.text ?? ''}</p>
    </form>
  )
}
