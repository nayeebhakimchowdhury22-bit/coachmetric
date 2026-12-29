'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { finishIntakeFile, removeIntakeFile, startIntakeFile } from '@/app/actions/forms'
import { fileProblem, INTAKE_ACCEPT, INTAKE_MAX_FILES } from '@/lib/app/intake-files'
import { Icon } from '@/components/Icon'
import { FileList, type FileRow } from './FileList'
import { toast } from '@/lib/toast'

// The documents that go to each new client by email when they send their starting answers. Saved as soon as they are
// uploaded: they are not part of the form's draft.
export function IntakeFiles({ ws, files }: { ws: string; files: FileRow[] }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  async function add(chosen: File[]) {
    setMsg(null)
    const have = files.map((f) => ({ size: f.size_bytes }))
    let done = 0
    for (const f of chosen) {
      const bad = fileProblem(f, have)
      if (bad) { setMsg(bad); break }
      setBusy(`Uploading ${f.name}…`)
      const problem = await upload(f).catch(() => "The upload didn't finish. Check your connection and try again.")
      if (problem) { setMsg(problem); break }
      have.push({ size: f.size }); done++
    }
    setBusy(null)
    if (done) { toast(done === 1 ? 'Document attached' : `${done} documents attached`); router.refresh() }
  }
  async function upload(f: File): Promise<string | null> {
    const s = await startIntakeFile(ws, f.name, f.size)
    if (!s.ok) return s.error
    const res = await fetch(s.uploadUrl, { method: 'PUT', headers: { 'Content-Type': s.mime, 'x-upsert': 'false' }, body: f.slice(0, f.size, s.mime) })
    if (!res.ok) return "The upload didn't finish. Check your connection and try again."
    const r = await finishIntakeFile(ws, s.id)
    return r.ok ? null : r.error
  }
  async function remove(f: FileRow) {
    setMsg(null); setBusy(`Removing ${f.name}…`)
    const r = await removeIntakeFile(ws, f.id).catch(() => ({ ok: false as const, error: "We couldn't remove it. Check your connection and try again." }))
    setBusy(null)
    if (!r.ok) return setMsg(r.error)
    toast('Document removed'); router.refresh()
  }

  return (
    <div className="attach">
      <h3>Documents for new clients</h3>
      <p className="small muted">Emailed to each client when they send this form, and kept in their portal. PDF, Word, Excel, PowerPoint, text or images: up to {INTAKE_MAX_FILES}, 15 MB together.</p>
      {files.length ? <FileList ws={ws} files={files} action={(f) => <button type="button" className="iconbtn" disabled={!!busy} onClick={() => void remove(f)} aria-label={`Remove ${f.name}`}>✕</button>} /> : null}
      <button type="button" className="btn secondary" disabled={!!busy || files.length >= INTAKE_MAX_FILES} onClick={() => input.current?.click()}><Icon name="paperclip" size={16} /> Upload attachment</button>
      <input ref={input} type="file" multiple accept={INTAKE_ACCEPT} hidden aria-label="Choose documents" tabIndex={-1}
        onChange={(e) => { const chosen = [...(e.target.files ?? [])]; e.target.value = ''; if (chosen.length) void add(chosen) }} />
      <p className="small muted" role="status">{busy}</p>
      <p role="alert">{msg}</p>
    </div>
  )
}
