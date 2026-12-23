'use client'
import { useEffect, useState, useTransition } from 'react'
import { claimWorkspace } from '@/app/actions/coach'
import { AuthFrame } from '@/components/AuthFrame'

// The list comes from the server, so both sides draw the same one. This device's own zone is chosen for the coach,
// and added when the browser knows it by an older name (Asia/Calcutta for Asia/Kolkata).
export function WelcomeForm({ zones }: { zones: string[] }) {
  const [tz, setTz] = useState('Europe/London')
  const [own, setOwn] = useState<string | null>(null)
  useEffect(() => { const here = Intl.DateTimeFormat().resolvedOptions().timeZone; if (here?.includes('/')) { setOwn(here); setTz(here) } }, [])
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <AuthFrame mood="setup" eyebrow="Almost there" title="Set up your coaching business"
      intro={<p>Confirm your time zone to create your workspace.</p>}>
      <form className="card" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await claimWorkspace(tz); if (r && !r.ok) setMsg(r.error) }) }}>
        <label htmlFor="tz">Time zone</label>
        <select id="tz" value={tz} onChange={(e) => setTz(e.target.value)} aria-describedby="tz-hint">
          {(own && !zones.includes(own) ? [own, ...zones] : zones).map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}
        </select>
        <p id="tz-hint" className="small muted">Sets when each day and week starts for you and your clients. You can change it later in Settings.</p>
        <p role="alert">{msg}</p>
        <button className="btn" disabled={pending} type="submit">{pending ? 'Creating…' : 'Create workspace'}</button>
      </form>
    </AuthFrame>
  )
}
