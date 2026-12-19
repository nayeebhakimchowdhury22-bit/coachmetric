'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveProfile } from '@/app/actions/settings'

type Values = { displayName: string; businessName: string; timeZone: string }

// Saved only when the coach presses Save, so a half-typed name never reaches clients.
export function ProfileForm({ ws, initial, zones, workspaceName }: { ws: string; initial: Values; zones: string[]; workspaceName: string }) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const dirty = v.displayName !== saved.displayName || v.businessName !== saved.businessName || v.timeZone !== saved.timeZone
  const zoneChanged = v.timeZone !== saved.timeZone

  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      setMsg(null)
      start(async () => {
        const r = await saveProfile(ws, v).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }))
        if (r.ok) { setSaved(v); setMsg({ ok: true, text: 'Profile saved.' }); router.refresh() }
        else setMsg({ ok: false, text: r.error })
      })
    }}>
      <label htmlFor="p-name">Your name</label>
      <input id="p-name" value={v.displayName} maxLength={80} required autoComplete="name"
        onChange={(e) => setV({ ...v, displayName: e.target.value })} aria-describedby="p-name-hint" />
      <p id="p-name-hint" className="small muted">Clients see this on the feedback you send.</p>

      <label htmlFor="p-business">Business name <span className="muted">(optional)</span></label>
      <input id="p-business" value={v.businessName} maxLength={80} autoComplete="organization"
        onChange={(e) => setV({ ...v, businessName: e.target.value })} aria-describedby="p-business-hint" />
      <p id="p-business-hint" className="small muted">Shown on your clients&apos; app and in invitation emails. Leave it blank to use &ldquo;{workspaceName}&rdquo;.</p>

      <label htmlFor="p-zone">Time zone</label>
      <select id="p-zone" value={v.timeZone} onChange={(e) => setV({ ...v, timeZone: e.target.value })} aria-describedby="p-zone-hint">
        {zones.map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}
      </select>
      <p id="p-zone-hint" className="small muted">
        {zoneChanged
          ? 'Dates from now on will follow the new time zone. Past check-ins, logs and planned sessions keep the dates and times they already have.'
          : 'Sets when each day and week starts for check-ins, habits and reminders.'}
      </p>

      <div className="row">
        <button className="btn" type="submit" disabled={pending || !dirty}>{pending ? 'Saving…' : 'Save profile'}</button>
        {dirty && !pending ? <span className="small muted">Unsaved changes</span> : null}
      </div>
      <p role="status" aria-live="polite" className={msg && !msg.ok ? 'error' : 'small muted'}>{msg?.text ?? ''}</p>
    </form>
  )
}
