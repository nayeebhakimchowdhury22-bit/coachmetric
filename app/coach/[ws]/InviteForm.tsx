'use client'
import { useState, useTransition } from 'react'
import { createInvitation } from '@/app/actions/invitations'

export function InviteForm({ workspaceId }: { workspaceId: string }) {
  const [email, setEmail] = useState('')
  const [link, setLink] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault(); setMsg(null); setLink(null)
      start(async () => {
        const r = await createInvitation(workspaceId, email)
        if (!r.ok) return setMsg(r.error)
        setLink(r.link); setEmail('')
      })
    }} noValidate>
      <label htmlFor="invite-email">Invite a client by email</label>
      <input id="invite-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
      <p className="small">Adults only. The link works once and expires in 7 days.</p>
      <p role="alert">{msg}</p>
      <button className="btn" disabled={pending} type="submit">{pending ? 'Creating…' : 'Create invitation'}</button>
      {link ? (
        <div className="card" role="status">
          <p>Invitation created. Email sending isn't connected yet (P10), so copy this link and send it to your client yourself. It's shown only once.</p>
          <code className="wrap">{link}</code>
        </div>
      ) : null}
    </form>
  )
}
