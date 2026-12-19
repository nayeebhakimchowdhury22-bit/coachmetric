'use client'
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { moveSession, type MoveRow } from '@/app/actions/calendar'

const short = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export function MoveForm({ ws, rule, on, date, time, min, max, back }: { ws: string; rule: string; on: string; date: string; time: string; today: string; min: string; max: string; back: string }) {
  const [to, setTo] = useState(date)
  const [at, setAt] = useState(time)
  const [scope, setScope] = useState<'one' | 'future'>('one')
  const [rows, setRows] = useState<MoveRow[] | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()
  const run = (apply: boolean) => start(async () => {
    setMsg(null)
    try {
      const r = await moveSession(ws, rule, on, to, at, scope, apply)
      if (!r.ok) { setRows(null); return setMsg(r.error) }
      setRows(r.rows)
      if (apply) { setDone(true); setMsg(scope === 'one' ? 'Session moved.' : 'Moved this and later sessions.') } // the page stays as it is; the calendar loads fresh
    } catch { setMsg("We couldn't do that. Try again.") }
  })
  const reset = () => { setRows(null); setDone(false) }
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(false) }}>
      <div className="grid2">
        <div><label htmlFor="mv-date">New day</label><input id="mv-date" type="date" min={min} max={max} value={to} required onChange={(e) => { setTo(e.target.value); reset() }} /></div>
        <div><label htmlFor="mv-time">New time</label><input id="mv-time" type="time" value={at} required onChange={(e) => { setAt(e.target.value); reset() }} /></div>
      </div>
      <fieldset className="choices" style={{ marginTop: 12 }}>
        <legend>Which sessions</legend>
        <label><input type="radio" name="scope" checked={scope === 'one'} onChange={() => { setScope('one'); reset() }} /> <span>Only this session</span></label>
        <label><input type="radio" name="scope" checked={scope === 'future'} onChange={() => { setScope('future'); reset() }} /> <span>This and later sessions</span></label>
      </fieldset>
      {!done ? <p><button className="btn small secondary" type="submit" disabled={pending}>Preview</button></p> : null}
      {rows ? (
        <div aria-live="polite">
          <h2 style={{ fontSize: 18 }}>{done ? 'What changed' : 'What will change'}</h2>
          <table><thead><tr><th scope="col">Was</th><th scope="col">Will be</th></tr></thead><tbody>
            {rows.map((r) => <tr key={r.original_date}><td>{short(r.from_date)} {r.from_time}</td><td>{short(r.to_date)} {r.to_time}</td></tr>)}
          </tbody></table>
          {scope === 'future' ? <p className="small muted">The rest of the plan follows the same pattern. Any one-off moves from this date on are replaced.</p> : null}
          {!done ? <p><button className="btn small" type="button" disabled={pending} onClick={() => run(true)}>Confirm move</button></p> : <p><Link className="btn small" href={back}>Back to the calendar</Link></p>}
        </div>
      ) : null}
      <p role="status" className="small">{msg}</p>
    </form>
  )
}
