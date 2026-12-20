'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { reviewMotion } from '@/app/actions/motion'

const CHECKS = [
  { k: 'movement', label: 'The movement and its range match this exact exercise' },
  { k: 'equipment', label: 'The equipment and set-up are right' },
  { k: 'cue', label: 'The on-screen cue is correct and safe' },
] as const

// Approving needs all three checks ticked; rejecting needs a reason. Either is recorded against this version only.
export function ReviewForm({ asset, status, next }: { asset: string; status: string; next: string | null }) {
  const router = useRouter()
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const all = CHECKS.every((c) => ticked[c.k])
  const decide = (d: 'approved' | 'rejected') => start(async () => {
    setMsg(null)
    const r = await reviewMotion(asset, d, note)
    if (!r.ok) return setMsg(r.error)
    if (next) router.push(`/admin/motion/${next}`)
    else { router.refresh(); setMsg(d === 'approved' ? 'Approved. Nothing else is waiting.' : 'Rejected. Nothing else is waiting.') }
  })
  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>Decision</h2>
      {status !== 'pending_review' ? <p className="small muted">Already {status === 'approved' ? 'approved' : 'rejected'}. You can change the decision.</p> : null}
      <fieldset className="mpchecks" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small muted">Before approving</legend>
        {CHECKS.map((c) => (
          <label key={c.k}>
            <input type="checkbox" checked={!!ticked[c.k]} onChange={(e) => setTicked((t) => ({ ...t, [c.k]: e.target.checked }))} /> {c.label}
          </label>
        ))}
      </fieldset>
      <label htmlFor="note">Note (needed to reject)</label>
      <textarea id="note" maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      <p role="alert">{msg}</p>
      <div className="row tight">
        <button className="btn" type="button" disabled={pending || !all} onClick={() => decide('approved')}>Approve for clients</button>
        <button className="btn secondary" type="button" disabled={pending || !note.trim()} onClick={() => decide('rejected')}>Reject</button>
      </div>
    </section>
  )
}
