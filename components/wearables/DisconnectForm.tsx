'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { disconnectDevice, deleteWearableData } from '@/app/actions/wearables'

export function DisconnectForm({ ws, connection, label, back }: { ws: string; connection: string; label: string; back: string }) {
  const [del, setDel] = useState(false)
  const [sure, setSure] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const router = useRouter()
  return (
    <div>
      <label className="check"><input type="checkbox" checked={del} onChange={(e) => setDel(e.target.checked)} /> <span>Also delete everything imported from {label}</span></label>
      <p className="small muted">Check-in entries you confirmed stay in your check-ins. Without this box, imported history stays and you can delete it later.</p>
      {sure ? (
        <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn danger" disabled={busy} onClick={() => start(async () => {
            const r = await disconnectDevice(ws, connection, del); if (!r.ok) setErr(r.error); else router.push(back)
          })}>{busy ? 'Disconnecting…' : `Yes, disconnect ${label}`}</button>
          <button type="button" className="btn secondary" onClick={() => setSure(false)}>Cancel</button>
        </div>
      ) : <button type="button" className="btn secondary" onClick={() => setSure(true)}>Disconnect {label}</button>}
      {err ? <p className="formerr" role="alert">{err}</p> : null}
    </div>
  )
}

export function DeleteDataButton({ ws, provider, label }: { ws: string; provider: string | null; label: string }) {
  const [sure, setSure] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const router = useRouter()
  return sure ? (
    <span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <button type="button" className="btn danger" disabled={busy} onClick={() => start(async () => {
        const r = await deleteWearableData(ws, provider); setMsg(r.ok ? 'Deleted.' : r.error); setSure(false); router.refresh()
      })}>{busy ? 'Deleting…' : 'Yes, delete it'}</button>
      <button type="button" className="btn secondary" onClick={() => setSure(false)}>Cancel</button>
    </span>
  ) : (
    <span><button type="button" className="btn secondary" onClick={() => setSure(true)}>{label}</button>{msg ? <span className="small muted" role="status"> {msg}</span> : null}</span>
  )
}
