'use client'
import { useState, useTransition } from 'react'
import { createInvitation } from '@/app/actions/invitations'
import { removePlanned } from '@/app/actions/imports'

type P = { id: string; display_name: string; email: string }

export function PlannedList({ ws, people }: { ws: string; people: P[] }) {
  const [msg, setMsg] = useState<Record<string, string>>({})
  const [link, setLink] = useState<{ id: string; link: string; emailed: boolean } | null>(null)
  const [pending, start] = useTransition()
  const say = (id: string, m: string) => setMsg((x) => ({ ...x, [id]: m }))
  return (
    <ul className="list">
      {people.map((p) => (
        <li key={p.id} style={{ display: 'block' }}>
          <div className="spread">
            <span className="wrap"><strong>{p.display_name}</strong> <span className="small muted">{p.email}</span></span>
            <span className="row" style={{ gap: 8 }}>
              <button className="btn small" disabled={pending} type="button" onClick={() => start(async () => {
                try {
                  const r = await createInvitation(ws, p.email)
                  if (r.ok) setLink({ id: p.id, link: r.link, emailed: r.emailed }); else say(p.id, r.error)
                } catch { say(p.id, "We couldn't do that. Try again.") }
              })}>Invite</button>
              <button className="link" disabled={pending} type="button" onClick={() => start(async () => {
                try { const r = await removePlanned(ws, p.id); if (!r.ok) say(p.id, r.error) } catch { say(p.id, "We couldn't do that. Try again.") }
              })}>Remove</button>
            </span>
          </div>
          {msg[p.id] ? <p role="alert" className="small">{msg[p.id]}</p> : null}
        </li>
      ))}
      {link ? (
        <li className="card" role="status" style={{ display: 'block' }}>
          <p>{link.emailed ? 'Invitation emailed. You can also send this link yourself. It is shown only once.'
            : "Invitation created, but we couldn't email it. Copy this link and send it yourself. It is shown only once."}</p>
          <code className="wrap">{link.link}</code>
        </li>
      ) : null}
    </ul>
  )
}
