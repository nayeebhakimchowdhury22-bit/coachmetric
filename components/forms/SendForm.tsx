'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { sendCustomForm } from '@/app/actions/forms'
import { toast } from '@/lib/toast'

type Person = { id: string; name: string; waiting: boolean }

// Choose clients and send them the published form. Someone who still has it to answer can't be sent it twice.
export function SendForm({ ws, form, people }: { ws: string; form: string; people: Person[] }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [to, setTo] = useState<Set<string>>(new Set())
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const find = q.trim().toLowerCase()
  const shown = people.filter((p) => p.name.toLowerCase().includes(find))
  const open = shown.filter((p) => !p.waiting)
  const all = open.length > 0 && open.every((p) => to.has(p.id))
  const set = (ids: string[], on: boolean) => setTo((s) => { const n = new Set(s); for (const id of ids) { if (on) n.add(id); else n.delete(id) } return n })
  const send = () => start(async () => {
    setMsg(null)
    const r = await sendCustomForm(ws, form, [...to]).catch(() => ({ ok: false as const, error: "We couldn't send it. Check your connection and try again." }))
    if (!r.ok) return setMsg(r.error)
    toast(`Form sent to ${r.sent} ${r.sent === 1 ? 'client' : 'clients'}`)
    setTo(new Set()); setQ(''); router.refresh()
  })
  return (
    <div className="sendform">
      <div className="sendtop">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" aria-label="Search clients" maxLength={80} />
        {open.length ? <label className="check"><input type="checkbox" checked={all} onChange={() => set(open.map((p) => p.id), !all)} /><span>Select all{find ? ' shown' : ''}</span></label> : null}
      </div>
      {shown.length ? (
        <ul className="sendlist" aria-label="Clients">
          {shown.map((p) => (
            <li key={p.id}><label className="check"><input type="checkbox" checked={to.has(p.id)} disabled={p.waiting} onChange={(e) => set([p.id], e.target.checked)} />
              <span>{p.name}</span>{p.waiting ? <span className="small muted">Has it, not answered yet</span> : null}</label></li>
          ))}
        </ul>
      ) : <p className="muted">No active client matches “{q}”.</p>}
      <p role="alert">{msg}</p>
      <button type="button" className="btn" disabled={!to.size || pending} onClick={send}>{pending ? 'Sending…' : to.size ? `Send to ${to.size} ${to.size === 1 ? 'client' : 'clients'}` : 'Send to clients'}</button>
      <p className="small muted">They get an alert and an email, and the form shows on their Today page.</p>
    </div>
  )
}
