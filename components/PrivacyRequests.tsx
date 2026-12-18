'use client'
import { useState, useTransition } from 'react'
import { submitRequest, withdrawRequest, updateRequest, eraseClient } from '@/app/actions/privacy'
import { MY_KIND, STATUS } from '@/lib/app/privacy-labels'

export type Req = { id: string; kind: string; status: string; received_at: string; due_at: string; outcome: string | null; client_id: string | null; name?: string | null }

const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// Client side: ask, see what was asked, withdraw.
export function ClientRequests({ ws, requests, archived }: { ws: string; requests: Req[]; archived: boolean }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const run = (f: () => Promise<{ ok: boolean; error?: string }>, done: string) => start(async () => {
    setMsg(null)
    try { const r = await f(); setMsg(r.ok ? done : r.error ?? null) } catch { setMsg("We couldn't send that. Try again.") }
  })
  const open = (k: string) => requests.some((r) => r.kind === k && (r.status === 'open' || r.status === 'in_progress'))
  const asks: [string, string][] = [['erasure', 'Ask my coach to delete my data'], ['rectification', 'Ask my coach to correct something'], ['objection', 'Object to how my data is used']]
  return (
    <div className="card">
      <p><a className="btn small secondary" href={`/c/${ws}/export`} download>Download my data</a></p>
      <p className="small muted">A file with everything your coach holds about you here: your measurements, check-ins, feedback, workouts and choices.</p>
      {!archived ? (
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {asks.map(([k, l]) => (
            <button key={k} className="btn small secondary" type="button" disabled={pending || open(k)}
              onClick={() => run(() => submitRequest(ws, k), 'Sent. Your coach will reply within one month.')}>{open(k) ? `${l} (sent)` : l}</button>
          ))}
        </div>
      ) : null}
      <p role="status" aria-live="polite">{msg}</p>
      {requests.length ? (
        <ul className="list">
          {requests.map((r) => (
            <li key={r.id}>
              <span><strong>{MY_KIND[r.kind]}</strong> <span className="small muted">{STATUS[r.status]}, sent {day(r.received_at)}</span></span>
              {r.status === 'open' || r.status === 'in_progress'
                ? <button className="link" type="button" disabled={pending} onClick={() => run(() => withdrawRequest(ws, r.id), 'Withdrawn.')}>Withdraw</button> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

// Coach side: one request with the actions that fit its kind.
export function RequestActions({ ws, r }: { ws: string; r: Req }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const go = (s: string, o: string | null) => start(async () => {
    setMsg(null)
    try { const x = await updateRequest(ws, r.id, s, o); setMsg(x.ok ? 'Saved.' : x.error) } catch { setMsg("We couldn't save that. Try again.") }
  })
  const done: Record<string, [string, string]> = {
    access: ['exported', 'Mark done (data sent)'], rectification: ['corrected', 'Mark done (corrected)'],
    restriction: ['restricted', 'Mark done (paused)'], objection: ['not_applicable', 'Mark done (answered)'],
  }
  return (
    <div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {r.status === 'open' ? <button className="btn small secondary" disabled={pending} type="button" onClick={() => go('in_progress', null)}>Start</button> : null}
        {r.client_id ? <a className="btn small secondary" href={`/coach/${ws}/clients/${r.client_id}${r.kind === 'access' ? '/export' : ''}`}
          {...(r.kind === 'access' ? { download: true } : {})}>{r.kind === 'access' ? 'Download their data' : 'Open client'}</a> : null}
        {r.kind !== 'erasure' ? <button className="btn small" disabled={pending} type="button" onClick={() => go('completed', done[r.kind][0])}>{done[r.kind][1]}</button> : null}
        <button className="link" disabled={pending} type="button" onClick={() => go('refused', null)}>Decline</button>
      </div>
      <p role="status" aria-live="polite" className="small">{msg}</p>
    </div>
  )
}

// Coach side: permanent erasure of an archived client, after retyping their name.
export function EraseClient({ ws, clientId, name }: { ws: string; clientId: string; name: string }) {
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!open) return <button className="btn small secondary" type="button" onClick={() => setOpen(true)}>Erase client data…</button>
  return (
    <form onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      start(async () => {
        try {
          const r = await eraseClient(ws, clientId, typed)
          if (r.ok) window.location.assign(`/coach/${ws}/clients`); else setMsg(r.error)
        } catch { setMsg("We couldn't do that. Try again.") }
      })
    }}>
      <p className="small">This permanently deletes {name}&apos;s measurements, check-ins, feedback, workouts and choices, and removes their access. It can&apos;t be undone. Download their data first if they asked for a copy.</p>
      <label htmlFor="erase-name">Type <strong>{name}</strong> to confirm</label>
      <input id="erase-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <button className="btn small" disabled={pending || typed !== name} type="submit">Erase permanently</button>
        <button className="link" type="button" onClick={() => { setOpen(false); setTyped('') }}>Cancel</button>
      </div>
      <p role="alert">{msg}</p>
    </form>
  )
}
