'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Icon } from '@/components/Icon'
import { startConversation } from '@/app/actions/messages'
import { findPeople, MESSAGE_MAX, type Person } from '@/lib/app/messages'
import { toast } from '@/lib/toast'

// Long rosters show the first matches; typing narrows them down.
const SHOWN = 50
const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()

// Choose a client, write, send. Sending turns messages on for that client, then opens the conversation.
export function NewMessage({ ws, people }: { ws: string; people: Person[] }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [to, setTo] = useState<Person | null>(null)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const search = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const found = findPeople(people, q)
  const left = MESSAGE_MAX - text.length

  const choose = (p: Person) => { setTo(p); setErr(''); requestAnimationFrame(() => box.current?.focus()) }
  const change = () => { setTo(null); setQ(''); setErr(''); requestAnimationFrame(() => search.current?.focus()) }
  const send = () => {
    const body = text.trim()
    if (!to || !body || pending) return
    setErr('')
    start(async () => {
      const r = await startConversation(ws, to.id, body).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }))
      if (!r.ok) { setErr(r.error); return }
      toast(`Message sent to ${to.name}`)
      // Back from the conversation goes to Messages, not to an empty form.
      router.replace(`/coach/${ws}/messages/${to.id}`)
    })
  }

  if (!to) return (
    <div className="newmsgpick">
      <label htmlFor="nm-search">Who is it for?</label>
      <input id="nm-search" ref={search} type="search" value={q} placeholder="Search clients" autoComplete="off" maxLength={80}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && found.length === 1) { e.preventDefault(); choose(found[0]) } }} />
      <p className="sr" role="status">{q ? `${found.length} ${found.length === 1 ? 'client' : 'clients'} found` : ''}</p>
      {found.length ? (
        <ul className="threadlist" aria-label="Clients">
          {found.slice(0, SHOWN).map((p) => (
            <li key={p.id}>
              <button type="button" className="thread" onClick={() => choose(p)}>
                <span className="avatar sm" aria-hidden="true">{initials(p.name)}</span>
                <span className="threadname">{p.name}</span>
                <Icon name="chevron" size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="muted newmsgnone">No active client matches “{q}”.</p>}
      {found.length > SHOWN ? <p className="small muted newmsgnone">Showing {SHOWN} of {found.length}. Type a name to find someone else.</p> : null}
    </div>
  )

  return (
    <form className="newmsgform" onSubmit={(e) => { e.preventDefault(); send() }}>
      <div className="newmsgto">
        <span className="avatar sm" aria-hidden="true">{initials(to.name)}</span>
        <span><span className="muted">To </span><strong>{to.name}</strong></span>
        <button type="button" className="btn small secondary" disabled={pending} onClick={change}>Change<span className="sr"> client</span></button>
      </div>
      <label htmlFor="nm-text">Message</label>
      <textarea id="nm-text" ref={box} rows={5} maxLength={MESSAGE_MAX} value={text} aria-describedby="nm-hint" aria-invalid={err ? true : undefined}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() } }} />
      <p id="nm-hint" className="small muted">
        {to.on ? (to.last ? 'This is added to your conversation so far.' : `${to.name} can reply to you.`) : `Sending turns messages on for ${to.name}, so they can reply.`}
        {left < 200 ? ` ${left} characters left.` : ''}
      </p>
      <p className={err ? 'error' : 'sr'} role="alert">{err}</p>
      <button className="btn" type="submit" disabled={pending || !text.trim()} aria-busy={pending}><Icon name="send" size={16} /> {pending ? 'Sending…' : 'Send message'}</button>
    </form>
  )
}
