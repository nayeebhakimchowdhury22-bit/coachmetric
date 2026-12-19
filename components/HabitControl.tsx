'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { logHabit } from '@/app/actions/habits'
import { hhmm, toMinutes, type Rule } from '@/lib/app/habits'

// The control a client uses on Today. In the builder it is shown as a preview with no saving.
export function HabitControl({ ws, assignment, date, rule, value, name, preview }: {
  ws?: string; assignment?: string; date?: string; rule: Rule; value: number | null; name: string; preview?: boolean
}) {
  const router = useRouter()
  const [v, setV] = useState<string>(value === null ? '' : rule.kind === 'time' ? hhmm(value) : String(value))
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const send = (n: number) => {
    if (preview || !ws || !assignment || !date) return
    setMsg(null)
    start(async () => {
      try {
        const r = await logHabit(ws, assignment, date, n)
        if (!r.ok) return setMsg(r.error)
        setMsg(r.success ? 'Done. Nice.' : 'Saved.'); router.refresh()
      } catch { setMsg("We couldn't save that. Try again.") }
    })
  }
  if (rule.kind === 'yesno') {
    return (
      <div className="habitctl" role="group" aria-label={name}>
        <button type="button" className={`btn small${value === 1 ? '' : ' secondary'}`} aria-pressed={value === 1} disabled={pending} onClick={() => send(1)}>Done</button>
        <button type="button" className="btn small secondary" aria-pressed={value === 0} disabled={pending} onClick={() => send(0)}>Not today</button>
        <span role="status" className="small">{msg}</span>
      </div>
    )
  }
  if (rule.kind === 'scale') {
    return (
      <div className="habitctl" role="group" aria-label={`${name}, 1 to 10`}>
        <div className="scalepick">{Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" aria-pressed={value === n} disabled={pending} onClick={() => send(n)}>{n}</button>
        ))}</div>
        <span role="status" className="small">{msg}</span>
      </div>
    )
  }
  return (
    <form className="habitctl" onSubmit={(e) => {
      e.preventDefault()
      const n = rule.kind === 'time' ? (v ? toMinutes(v) : NaN) : Number(v)
      if (!Number.isFinite(n)) return setMsg('Enter a value.')
      send(n)
    }}>
      <input aria-label={name} type={rule.kind === 'time' ? 'time' : 'number'} inputMode={rule.kind === 'time' ? undefined : 'decimal'} min={0} step="any"
        value={v} onChange={(e) => setV(e.target.value)} style={{ maxWidth: 140 }} />
      {rule.unit && rule.kind === 'number' ? <span className="small muted">{rule.unit}</span> : null}
      <button type="submit" className="btn small" disabled={pending}>Save</button>
      <span role="status" className="small">{msg}</span>
    </form>
  )
}
