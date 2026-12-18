'use client'
import { useState, useTransition } from 'react'
import { assignProgramme, setArchived, setTarget } from '@/app/actions/coaching'

export function TargetForm({ ws, clientId, metric, label, current, today }: { ws: string; clientId: string; metric: string; label: string; current: number | null; today: string }) {
  const [value, setValue] = useState(current === null ? '' : String(current))
  const [starts, setStarts] = useState(today)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <form className="grid2" style={{ alignItems: 'end', marginBottom: 12 }} onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      const t = value.trim() === '' ? null : Number(value)
      start(async () => {
        try { const r = await setTarget(ws, clientId, metric, t, starts); setMsg(r.ok ? 'Saved. Earlier days keep their old target.' : r.error) }
        catch { setMsg("We couldn't save that. Try again.") }
      })
    }}>
      <div><label htmlFor={`t-${metric}`}>{label} target</label><input id={`t-${metric}`} type="number" inputMode="decimal" min={0} value={value} onChange={(e) => setValue(e.target.value)} placeholder="None" /></div>
      <div><label htmlFor={`s-${metric}`}>From</label><input id={`s-${metric}`} type="date" value={starts} onChange={(e) => setStarts(e.target.value)} /></div>
      <div style={{ gridColumn: '1 / -1' }}><button className="btn small" disabled={pending} type="submit">Save {label.toLowerCase()} target</button> <span role="status" className="small">{msg}</span></div>
    </form>
  )
}

export function AssignForm({ ws, clientId, versions, today }: { ws: string; clientId: string; versions: { id: string; label: string }[]; today: string }) {
  const [v, setV] = useState(versions[0]?.id ?? '')
  const [starts, setStarts] = useState(today)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!versions.length) return <p className="small muted">Publish a programme first, then assign it here.</p>
  return (
    <form onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      start(async () => {
        try { const r = await assignProgramme(ws, clientId, v, starts); setMsg(r.ok ? 'Assigned. The previous programme ends the day before.' : r.error) }
        catch { setMsg("We couldn't save that. Try again.") }
      })
    }}>
      <label htmlFor="assign-v">Programme</label>
      <select id="assign-v" value={v} onChange={(e) => setV(e.target.value)}>{versions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      <label htmlFor="assign-s" style={{ marginTop: 12 }}>Starts</label>
      <input id="assign-s" type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />
      <button className="btn small" disabled={pending} type="submit">Assign</button> <span role="status" className="small">{msg}</span>
    </form>
  )
}

export function ArchiveButton({ ws, clientId, archived }: { ws: string; clientId: string; archived: boolean }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [pending, start] = useTransition()
  const run = () => start(async () => {
    try { const r = await setArchived(ws, clientId, !archived); setMsg(r.ok ? null : r.error); setConfirming(false) }
    catch { setMsg("We couldn't save that. Try again.") }
  })
  return (
    <div>
      {archived ? <button className="btn small" disabled={pending} onClick={run} type="button">Restore client</button>
        : confirming ? (
          <div className="row">
            <span className="small">Archive? They keep read-only access to their history and free up a place.</span>
            <button className="btn small" disabled={pending} onClick={run} type="button">Yes, archive</button>
            <button className="link" type="button" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        ) : <button className="btn small secondary" type="button" onClick={() => setConfirming(true)}>Archive client</button>}
      <p role="alert">{msg}</p>
    </div>
  )
}
