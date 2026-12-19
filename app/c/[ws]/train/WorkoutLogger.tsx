'use client'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { logWorkout } from '@/app/actions/client'

export type Session = {
  id: string; name: string
  exercises: { exercise_id: string; name: string; sets: number; rep_low: number; rep_high: number; kg: number | null; cues?: string | null; video?: string | null }[]
}
type SetRow = { exercise_id: string; set_number: number; kg: string; reps: string; warmup?: boolean }

const key = (ws: string, session: string) => `cm-workout:${ws}:${session}`
// When this session was opened on this phone, so the coach sees how long it took. Cleared once saved.
const startKey = (ws: string, session: string) => `cm-workout-start:${ws}:${session}`

// Logs one session. The request id is made once and kept on this device until the server
// confirms, so pressing Save again after a dropped connection never creates a second workout.
export function WorkoutLogger({ ws, today, sessions, suggested }: { ws: string; today: string; sessions: Session[]; suggested: string }) {
  const router = useRouter()
  const [sid, setSid] = useState(suggested)
  const session = sessions.find((s) => s.id === sid)!
  const blank = (s: Session): SetRow[] => s.exercises.flatMap((x) => Array.from({ length: x.sets }, (_, i) => ({
    exercise_id: x.exercise_id, set_number: i + 1, kg: x.kg === null ? '' : String(x.kg), reps: String(x.rep_high),
  })))
  const [rows, setRows] = useState<SetRow[]>(() => blank(session))
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    const saved = localStorage.getItem(key(ws, sid))
    if (saved) {
      const p = JSON.parse(saved) as { rows: SetRow[] }
      setRows(p.rows)
      setMsg('This workout was not sent yet. Check it and press Save to send it again.')
    } else setRows(blank(sessions.find((s) => s.id === sid)!))
    const started = localStorage.getItem(startKey(ws, sid))
    if (!started || Date.now() - Date.parse(started) > 6 * 3600 * 1000) localStorage.setItem(startKey(ws, sid), new Date().toISOString())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, sid])

  const update = (i: number, field: 'kg' | 'reps', v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [field]: v } : x)))
  const toggleWarmup = (i: number) => setRows((r) => r.map((x, j) => (j === i ? { ...x, warmup: !x.warmup } : x)))

  const submit = () => {
    setMsg(null)
    const sets = rows.filter((r) => r.reps.trim() !== '').map((r) => ({ exercise_id: r.exercise_id, set_number: r.set_number, kg: Number(r.kg || 0), reps: Number(r.reps), ...(r.warmup ? { warmup: true } : {}) }))
    if (!sets.length) return setMsg('Fill in at least one set.')
    if (sets.some((s) => !Number.isFinite(s.kg) || s.kg < 0 || s.kg > 1000 || !Number.isInteger(s.reps) || s.reps < 0 || s.reps > 200))
      return setMsg('Check the numbers: kg from 0 to 1000 and whole reps from 0 to 200.')
    const stored = localStorage.getItem(key(ws, sid))
    const prev = stored ? (JSON.parse(stored) as { requestId: string; date: string }) : null
    const requestId = prev?.requestId ?? crypto.randomUUID()
    const date = prev?.date ?? today
    localStorage.setItem(key(ws, sid), JSON.stringify({ requestId, date, rows }))
    start(async () => {
      try {
        const r = await logWorkout(ws, requestId, sid, date, sets, localStorage.getItem(startKey(ws, sid)))
        if (!r.ok) return setMsg(r.error)
        localStorage.removeItem(key(ws, sid)); localStorage.removeItem(startKey(ws, sid))
        setMsg(null)
        router.refresh()
        setRows(blank(session))
        setMsg('Workout saved. Nice work.')
      } catch {
        setMsg('No connection. Your workout is kept on this phone. Press Save again when you are back online.')
      }
    })
  }

  return (
    <div className="card">
      <label htmlFor="session">Session</label>
      <select id="session" value={sid} onChange={(e) => setSid(e.target.value)}>
        {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}{s.id === suggested ? ' (next up)' : ''}</option>)}
      </select>
      {session.exercises.map((x) => (
        <div key={x.exercise_id} style={{ marginTop: 16 }}>
          <strong>{x.name}</strong> <span className="small muted">{x.sets} × {x.rep_low === x.rep_high ? x.rep_low : `${x.rep_low}–${x.rep_high}`} reps</span>
          {x.cues ? <p className="small" style={{ margin: '2px 0 0', whiteSpace: 'pre-line' }}>{x.cues}</p> : null}
          {x.video ? <p className="small" style={{ margin: '2px 0 0' }}><a href={x.video} target="_blank" rel="noopener noreferrer">Watch how it's done</a></p> : null}
          <div className="sets small muted" aria-hidden="true"><span>Set</span><span>kg</span><span>Reps</span><span>Warm-up</span></div>
          {rows.map((r, i) => r.exercise_id !== x.exercise_id ? null : (
            <div className="sets" key={i}>
              <span>{r.set_number}</span>
              <input aria-label={`${x.name} set ${r.set_number} kg`} inputMode="decimal" type="number" min={0} max={1000} step={0.5} value={r.kg} onChange={(e) => update(i, 'kg', e.target.value)} />
              <input aria-label={`${x.name} set ${r.set_number} reps`} inputMode="numeric" type="number" min={0} max={200} step={1} value={r.reps} onChange={(e) => update(i, 'reps', e.target.value)} />
              <label className="wu"><input type="checkbox" checked={!!r.warmup} onChange={() => toggleWarmup(i)} aria-label={`${x.name} set ${r.set_number} is a warm-up`} /></label>
            </div>
          ))}
        </div>
      ))}
      <p className="small muted">Leave reps empty for a set you skipped.</p>
      <p role="status" aria-live="polite">{msg}</p>
      <button className="btn" type="button" disabled={pending} onClick={submit}>{pending ? 'Saving…' : 'Save workout'}</button>
    </div>
  )
}
