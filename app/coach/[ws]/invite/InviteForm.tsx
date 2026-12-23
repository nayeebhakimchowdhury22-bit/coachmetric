'use client'
import { useState, useTransition } from 'react'
import { createInvitation } from '@/app/actions/invitations'
import { ReminderBoxes } from '@/components/ReminderChoices'
import { CheckinDaySelect } from '@/components/CheckinDay'

export function InviteForm({ workspaceId, defaultEmail = '' }: { workspaceId: string; defaultEmail?: string }) {
  const [email, setEmail] = useState(defaultEmail)
  const [link, setLink] = useState<string | null>(null)
  const [emailed, setEmailed] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [rem, setRem] = useState({ daily: false, weekly: true })
  const [day, setDay] = useState(1)
  const [pending, start] = useTransition()
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault(); setMsg(null); setLink(null)
      start(async () => {
        const r = await createInvitation(workspaceId, email, rem, day)
        if (!r.ok) return setMsg(r.error)
        setLink(r.link); setEmailed(r.emailed); setEmail('')
      })
    }} noValidate>
      <label htmlFor="invite-email">Invite a client by email</label>
      <input id="invite-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
      <p className="small">Adults only. The link works once and expires in 7 days.</p>
      <CheckinDaySelect id="invite-day" value={day} disabled={pending} onChange={setDay} />
      <ReminderBoxes idp="invite" daily={rem.daily} weekly={rem.weekly} disabled={pending} onChange={setRem} />
      <p role="alert">{msg}</p>
      <button className="btn" disabled={pending} type="submit">{pending ? 'Creating…' : 'Create invitation'}</button>
      {link ? (
        <div className="card" role="status">
          <p>{emailed
            ? "Invitation emailed. If it doesn't arrive, ask them to look in Junk or Spam and mark it as not junk, or send them this link yourself. It's shown only once."
            : "Invitation created, but we couldn't email it. Copy this link and send it to your client yourself. It's shown only once."}</p>
          <code className="wrap">{link}</code>
        </div>
      ) : null}
    </form>
  )
}
