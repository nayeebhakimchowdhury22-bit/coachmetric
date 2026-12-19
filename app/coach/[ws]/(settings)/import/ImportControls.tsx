'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { stageImport, commitImport, cancelImport, undoImport } from '@/app/actions/imports'

export function UploadForm({ ws }: { ws: string }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      const form = new FormData(e.currentTarget)
      start(async () => {
        try {
          const r = await stageImport(ws, form)
          if (r.ok) router.push(`/coach/${ws}/import?job=${r.job}`); else setMsg(r.error)
        } catch { setMsg("We couldn't read that file. Try again.") }
      })
    }}>
      <label htmlFor="import-file">Client list (CSV file)</label>
      <input id="import-file" name="file" type="file" accept=".csv,text/csv" required />
      <p className="small muted">Two columns: name and email. Up to 200 people and 100 KB. Nothing is saved until you confirm.</p>
      <button className="btn" disabled={pending} type="submit">{pending ? 'Checking…' : 'Check file'}</button>
      <p role="alert">{msg}</p>
    </form>
  )
}

export function ConfirmImport({ ws, job, count }: { ws: string; job: string; count: number }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const run = (f: () => Promise<{ ok: boolean; error?: string }>, to: string) => start(async () => {
    setMsg(null)
    try { const r = await f(); if (r.ok) router.push(to); else setMsg(r.error ?? null) } catch { setMsg("We couldn't do that. Try again.") }
  })
  return (
    <div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {count > 0 ? <button className="btn" disabled={pending} type="button"
          onClick={() => run(() => commitImport(ws, job, count), `/coach/${ws}/invite`)}>
          Add {count === 1 ? '1 person' : `${count} people`} to my planned list</button> : null}
        <button className="btn secondary" disabled={pending} type="button" onClick={() => run(() => cancelImport(ws, job), `/coach/${ws}/import`)}>Cancel</button>
      </div>
      <p role="alert">{msg}</p>
    </div>
  )
}

export function UndoImport({ ws, job }: { ws: string; job: string }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <span>
      <button className="link" disabled={pending} type="button" onClick={() => start(async () => {
        try { const r = await undoImport(ws, job); setMsg(r.ok ? 'Undone.' : r.error) } catch { setMsg("We couldn't do that. Try again.") }
      })}>Undo</button> <span role="status" className="small">{msg}</span>
    </span>
  )
}
