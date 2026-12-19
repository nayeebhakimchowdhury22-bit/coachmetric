'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setTrainingSchedule, type Slot } from '@/app/actions/calendar'
import { DAYS } from '@/lib/app/calendar'


// The client's week: which session on which day, at what time. Saving starts a new plan from the chosen
// date; earlier weeks keep the plan they had.
export function ScheduleForm({ ws, clientId, today, sessions, current }: { ws: string; clientId: string; today: string; sessions: { id: string; name: string }[]; current: Slot[] }) {
  const router = useRouter()
  const [rows, setRows] = useState<Slot[]>(current.length ? current : sessions.map((s, i) => ({ session: s.id, weekday: [1, 3, 5, 2, 4, 6, 7][i] ?? 1, time: '07:00' })))
  const [from, setFrom] = useState(today)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = (i: number, patch: Partial<Slot>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <form onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      start(async () => {
        try {
          const r = await setTrainingSchedule(ws, clientId, from, rows)
          if (!r.ok) return setMsg(r.error)
          setMsg(r.n ? 'Plan saved. It shows on the calendar and on their Train page.' : 'Plan cleared.'); router.refresh()
        } catch { setMsg("We couldn't save that. Try again.") }
      })
    }}>
      <div className="slots">
        {rows.map((r, i) => (
          <div key={i} className="slotrow" role="group" aria-label={`Planned session ${i + 1}`}>
            <select aria-label="Session" value={r.session} onChange={(e) => set(i, { session: e.target.value })}>{sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <select aria-label="Day" value={r.weekday} onChange={(e) => set(i, { weekday: Number(e.target.value) })}>{DAYS.map((d, k) => <option key={d} value={k + 1}>{d}</option>)}</select>
            <input aria-label="Time" type="time" value={r.time} required onChange={(e) => set(i, { time: e.target.value })} />
            <button type="button" className="btn small secondary" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
      </div>
      <p className="row">
        {rows.length < 14 ? <button type="button" className="btn small secondary" onClick={() => setRows([...rows, { session: sessions[0]!.id, weekday: 1, time: '07:00' }])}>Add a session</button> : null}
        <label className="inline small" htmlFor="plan-from">Starting</label>
        <input id="plan-from" type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} required style={{ maxWidth: 170 }} />
      </p>
      <p><button className="btn small" type="submit" disabled={pending}>Save plan</button> <span role="status" className="small">{msg}</span></p>
    </form>
  )
}
