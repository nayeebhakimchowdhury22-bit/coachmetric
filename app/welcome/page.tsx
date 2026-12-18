'use client'
import { useState, useTransition } from 'react'
import { claimWorkspace } from '@/app/actions/coach'
import { AuthFrame } from '@/components/AuthFrame'

const zones = ['Europe/London', 'Europe/Dublin']

export default function Welcome() {
  const [tz, setTz] = useState('Europe/London')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <AuthFrame mood="setup" eyebrow="You're approved" title="Set up your coaching business"
      intro={<p>Your coach account has been approved for the pilot. Confirm your time zone to create your workspace.</p>}>
      <form className="card" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await claimWorkspace(tz); if (r && !r.ok) setMsg(r.error) }) }}>
        <label htmlFor="tz">Time zone</label>
        <select id="tz" value={tz} onChange={(e) => setTz(e.target.value)}>
          {zones.map((z) => <option key={z}>{z}</option>)}
        </select>
        <p role="alert">{msg}</p>
        <button className="btn" disabled={pending} type="submit">{pending ? 'Creating…' : 'Create workspace'}</button>
      </form>
    </AuthFrame>
  )
}
