'use client'
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { assignProgramme } from '@/app/actions/coaching'
import { assignTemplate } from '@/app/actions/templates'

type Client = { id: string; name: string; current: string | null }

// Gives a template or a published programme to a client from its own page.
export function AssignPanel({ ws, what, clients, start, scheduled }: {
  ws: string; what: { template: string } | { version: string }; clients: Client[]; start: string; scheduled: boolean
}) {
  const router = useRouter()
  const [c, setC] = useState('')
  const [from, setFrom] = useState(start)
  const [time, setTime] = useState('07:00')
  const [msg, setMsg] = useState<string | null>(null)
  const [done, setDone] = useState<Client | null>(null)
  const [pending, go] = useTransition()
  const chosen = clients.find((x) => x.id === c) ?? null
  if (!clients.length) return <p className="small muted">Invite a client first, then assign this to them. <Link href={`/coach/${ws}/invite`}>Invite a client</Link></p>
  return (
    <form className="pv-assign" onSubmit={(e) => {
      e.preventDefault(); setMsg(null); setDone(null)
      if (!chosen) return setMsg('Choose a client.')
      go(async () => {
        try {
          const r = 'template' in what ? await assignTemplate(ws, what.template, chosen.id, from, time) : await assignProgramme(ws, chosen.id, what.version, from, time)
          if (!r.ok) return setMsg(r.error)
          setDone(chosen); setC(''); router.refresh()
        } catch { setMsg("We couldn't save that. Check your connection and try again.") }
      })
    }}>
      <div><label htmlFor="pv-client">Client</label>
        <select id="pv-client" value={c} onChange={(e) => setC(e.target.value)}>
          <option value="">Choose a client</option>
          {clients.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select></div>
      <div className="pv-when">
        <div><label htmlFor="pv-start">Starts</label><input id="pv-start" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        {scheduled ? <div><label htmlFor="pv-time">Usual time</label><input id="pv-time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></div> : null}
      </div>
      {chosen?.current ? <p className="small">{chosen.name} is on {chosen.current}. It ends the day before this starts, and their history stays.</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Assigning…' : 'Assign to client'}</button>
      <p role="status" className="small pv-msg">{done ? <>Assigned to {done.name}. <Link href={`/coach/${ws}/clients/${done.id}?tab=training`}>Open their training</Link></> : msg}</p>
    </form>
  )
}
