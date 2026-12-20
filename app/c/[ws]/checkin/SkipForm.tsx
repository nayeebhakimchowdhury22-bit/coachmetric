'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { requestSkip, withdrawSkip } from '@/app/actions/client'

const REASONS: [string, string][] = [['travel', 'Travelling'], ['illness', 'Unwell'], ['holiday', 'On holiday'], ['busy', 'A busy week'], ['other', 'Something else']]
type Req = { id: string; week_start: string; status: string; reason: string }

export function SkipForm({ ws, weeks, requests }: { ws: string; weeks: { value: string; label: string }[]; requests: Req[] }) {
  const router = useRouter()
  const open = weeks.filter((w) => !requests.some((r) => r.week_start === w.value && (r.status === 'pending' || r.status === 'approved')))
  const [week, setWeek] = useState(open[0]?.value ?? '')
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const run = (f: () => Promise<{ ok: boolean; error?: string }>, done?: string) => start(async () => {
    setMsg(null)
    try {
      const r = await f()
      if (!r.ok) return setMsg(r.error ?? null)
      if (done) setMsg(done)
      router.refresh()
    } catch { setMsg("We couldn't send that. Check your connection and try again.") }
  })
  const wl = (v: string) => weeks.find((w) => w.value === v)?.label ?? v
  const live = requests.filter((r) => weeks.some((w) => w.value === r.week_start))

  // Folded away until it's needed, so the weekly form is the only thing asking for attention. It stays
  // open while a request is live or a message is showing.
  return (
    <details className="card skipcard" open={live.length > 0 || !!msg || undefined}>
      <summary><h2>Can't check in this week?</h2></summary>
      {live.map((r) => (
        <div key={r.id} className="spread" style={{ marginBottom: 10 }}>
          <span>{wl(r.week_start)}: {r.status === 'pending' ? 'waiting for your coach' : r.status === 'approved' ? 'skip agreed' : r.status === 'declined' ? 'your coach would like your check-in' : 'request withdrawn'}</span>
          {r.status === 'pending' ? <button className="btn small secondary" type="button" disabled={pending} onClick={() => run(() => withdrawSkip(ws, r.id))}>Withdraw</button> : null}
        </div>
      ))}
      {open.length ? (
        <form onSubmit={(e) => { e.preventDefault(); if (!reason) return setMsg('Choose a reason.'); run(() => requestSkip(ws, week, reason), 'Sent. Your coach will let you know.') }}>
          <p className="small muted" style={{ marginTop: 0 }}>Ask your coach to skip a week. You only pick a reason, nothing else is shared.</p>
          <div className="row">
            <label className="field"><span className="small">Week</span>
              <select value={week} onChange={(e) => setWeek(e.target.value)}>{open.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}</select>
            </label>
            <label className="field"><span className="small">Reason</span>
              <select value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Choose…</option>
                {REASONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
          <button className="btn secondary" type="submit" disabled={pending} style={{ marginTop: 12 }}>{pending ? 'Sending…' : 'Ask to skip'}</button>
        </form>
      ) : null}
      <p role="alert" className="small">{msg}</p>
    </details>
  )
}
