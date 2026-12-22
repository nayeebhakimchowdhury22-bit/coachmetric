'use client'
import { useState, useTransition } from 'react'
import { assignProgramme, setArchived, setTarget, startPhase, endPhase } from '@/app/actions/coaching'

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

export function AssignForm({ ws, clientId, versions, today }: { ws: string; clientId: string; versions: { id: string; label: string; weeks?: number | null }[]; today: string }) {
  const [v, setV] = useState(versions[0]?.id ?? '')
  const [starts, setStarts] = useState(today)
  const [time, setTime] = useState('07:00')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const weeks = versions.find((x) => x.id === v)?.weeks ?? null
  if (!versions.length) return <p className="small muted">Publish a programme first, then assign it here.</p>
  return (
    <form onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      start(async () => {
        try { const r = await assignProgramme(ws, clientId, v, starts, time); setMsg(r.ok ? 'Assigned. The previous programme ends the day before.' : r.error) }
        catch { setMsg("We couldn't save that. Try again.") }
      })
    }}>
      <label htmlFor="assign-v">Programme</label>
      <select id="assign-v" value={v} onChange={(e) => setV(e.target.value)}>{versions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      <label htmlFor="assign-s" style={{ marginTop: 12 }}>Starts</label>
      <input id="assign-s" type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />
      {weeks ? <><label htmlFor="assign-t" style={{ marginTop: 12 }}>Usual time</label><input id="assign-t" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
        <p className="small muted">A {weeks}-week schedule. Day 1 is the start date, and every session goes on their calendar.</p></> : null}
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

// CM09: one open phase at a time. The goal sets which direction the weekly rate is compared in.
export function PhaseForm({ ws, clientId, today, units, hasOpen }: { ws: string; clientId: string; today: string; units: 'metric' | 'imperial'; hasOpen: boolean }) {
  const [name, setName] = useState('')
  const [goal, setGoal] = useState<'lose' | 'gain' | 'maintain'>('lose')
  const [starts, setStarts] = useState(today)
  const [rate, setRate] = useState('')
  const [base, setBase] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const unit = units === 'imperial' ? 'lb' : 'kg'
  return (
    <form onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      const r = rate.trim() === '' || goal === 'maintain' ? null : Number(rate)
      const b = base.trim() === '' ? null : Math.round((units === 'imperial' ? Number(base) * 0.45359237 : Number(base)) * 10) / 10
      start(async () => {
        try {
          const res = await startPhase(ws, clientId, { name, goal, starts, rate: r, baselineKg: b })
          setMsg(res.ok ? (hasOpen ? 'Saved. The previous phase now ends the day before.' : 'Saved.') : res.error)
          if (res.ok) { setName(''); setRate(''); setBase('') }
        } catch { setMsg("We couldn't save that. Try again.") }
      })
    }}>
      <div className="grid2">
        <div><label htmlFor="ph-name">Phase name</label><input id="ph-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="For example, Spring cut" required /></div>
        <div>
          <label htmlFor="ph-goal">Goal</label>
          <select id="ph-goal" value={goal} onChange={(e) => setGoal(e.target.value as typeof goal)}>
            <option value="lose">Lose weight</option><option value="gain">Gain weight</option><option value="maintain">Maintain</option>
          </select>
        </div>
        <div><label htmlFor="ph-start">Starts</label><input id="ph-start" type="date" value={starts} onChange={(e) => setStarts(e.target.value)} required /></div>
        <div>
          <label htmlFor="ph-rate">Planned rate (% of body weight a week)</label>
          <input id="ph-rate" type="number" inputMode="decimal" step="0.05" min="0.05" max="2" value={goal === 'maintain' ? '' : rate} disabled={goal === 'maintain'}
            onChange={(e) => setRate(e.target.value)} placeholder={goal === 'maintain' ? 'Not used' : 'For example, 0.5'} />
        </div>
        <div><label htmlFor="ph-base">Starting weight ({unit}, optional)</label><input id="ph-base" type="number" inputMode="decimal" step="0.1" value={base} onChange={(e) => setBase(e.target.value)} /></div>
      </div>
      <p><button className="btn small" disabled={pending} type="submit">Start phase</button> <span role="status" className="small">{msg}</span></p>
    </form>
  )
}

export function EndPhaseButton({ ws, clientId, today }: { ws: string; clientId: string; today: string }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <p className="small">
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => start(async () => {
        try { const r = await endPhase(ws, clientId, today); setMsg(r.ok ? 'Phase ended today.' : r.error) } catch { setMsg("We couldn't save that. Try again.") }
      })}>End this phase today</button> <span role="status">{msg}</span>
    </p>
  )
}
