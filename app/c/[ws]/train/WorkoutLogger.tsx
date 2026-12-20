'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { logWorkout } from '@/app/actions/client'
import { MotionPlayer } from '@/components/MotionPlayer'
import { fromStoredKg, toStoredKg, rxFacts, usableDraft, type DraftRow, type LoadUnit, type EffortKind } from '@/lib/app/plan'
import { toLines, toneOf, cap } from '@/lib/app/exercises'

type Last = { date: string; sets: { kg: number; reps: number }[] } | null
export type Alt = { id: string; name: string; muscle?: string | null; equipment?: string | null; cues: string | null; video: string | null; motion?: string | null; kg: number | null; last: Last }
export type SessionExercise = {
  exercise_id: string; name: string; sets: number; rep_low: number; rep_high: number; kg: number | null
  muscle?: string | null; equipment?: string | null
  cues?: string | null; video?: string | null; motion?: string | null
  load_unit: LoadUnit; effort_kind: EffortKind | null; effort: number | null; rest_seconds: number | null; tempo: string | null; note: string | null
  alternatives: Alt[]; last: Last
}
export type Session = { id: string; name: string; exercises: SessionExercise[] }
type SetRow = DraftRow
type Swaps = Record<string, string>

const key = (ws: string, session: string) => `cm-workout:${ws}:${session}`
// When this session was opened on this phone, so the coach sees how long it took. Cleared once saved.
const startKey = (ws: string, session: string) => `cm-workout-start:${ws}:${session}`
// Sets typed so far, so a workout interrupted by a call, a closed tab or a flat battery can be picked up again.
const draftKey = (ws: string, session: string) => `cm-workout-draft:${ws}:${session}`

const dayLabel = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const shown = (kg: number | null, unit: LoadUnit) => (kg === null ? '' : String(fromStoredKg(kg, unit)))

// Logs one session. The request id is made once and kept on this device until the server
// confirms, so pressing Save again after a dropped connection never creates a second workout.
export function WorkoutLogger({ ws, today, sessions, suggested, chosen }: { ws: string; today: string; sessions: Session[]; suggested: string; chosen?: string }) {
  const router = useRouter()
  const [sid, setSid] = useState(chosen && sessions.some((s) => s.id === chosen) ? chosen : suggested)
  const session = sessions.find((s) => s.id === sid)!
  const blank = (s: Session): SetRow[] => s.exercises.flatMap((x) => Array.from({ length: x.sets }, (_, i) => ({
    slot: x.exercise_id, set_number: i + 1, kg: shown(x.kg, x.load_unit), reps: String(x.rep_high),
  })))
  const [rows, setRows] = useState<SetRow[]>(() => blank(session))
  const [swaps, setSwaps] = useState<Swaps>({})
  const [resumedAt, setResumedAt] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const dirty = useRef(false)
  const slots = (s: Session) => s.exercises.map((x) => ({ exercise_id: x.exercise_id, alternatives: x.alternatives.map((a) => a.id) }))

  // Open the session in progress on this phone, unless the person picked one.
  useEffect(() => {
    if (chosen) return
    let best: { id: string; at: number } | null = null
    for (const s of sessions) {
      const d = usableDraft(localStorage.getItem(draftKey(ws, s.id)), Date.now(), slots(s))
      if (d && (!best || Date.parse(d.savedAt) > best.at)) best = { id: s.id, at: Date.parse(d.savedAt) }
    }
    if (best && best.id !== sid) setSid(best.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    dirty.current = false
    const s = sessions.find((x) => x.id === sid)!
    const saved = localStorage.getItem(key(ws, sid))
    const draft = usableDraft(localStorage.getItem(draftKey(ws, sid)), Date.now(), slots(s))
    setResumedAt(null)
    if (saved) {
      const p = JSON.parse(saved) as { rows: (SetRow & { exercise_id?: string })[]; swaps?: Swaps }
      setRows(p.rows.map((r) => ({ ...r, slot: r.slot ?? r.exercise_id! })))
      setSwaps(p.swaps ?? {})
      setMsg('This workout was not sent yet. Check it and press Save to send it again.')
    } else if (draft) {
      setRows(draft.rows); setSwaps(draft.swaps); setResumedAt(draft.savedAt); setMsg(null)
    } else {
      localStorage.removeItem(draftKey(ws, sid))
      setRows(blank(s)); setSwaps({})
    }
    const started = localStorage.getItem(startKey(ws, sid))
    if (!started || Date.now() - Date.parse(started) > 6 * 3600 * 1000) localStorage.setItem(startKey(ws, sid), new Date().toISOString())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, sid])

  // Keep what has been typed on this phone after every change.
  useEffect(() => {
    if (!dirty.current) return
    localStorage.setItem(draftKey(ws, sid), JSON.stringify({ v: 1, savedAt: new Date().toISOString(), rows, swaps }))
  }, [ws, sid, rows, swaps])

  const exOf = (slot: string) => session.exercises.find((x) => x.exercise_id === slot)!
  const update = (i: number, field: 'kg' | 'reps', v: string) => { dirty.current = true; setRows((r) => r.map((x, j) => (j === i ? { ...x, [field]: v } : x))) }
  const toggleWarmup = (i: number) => { dirty.current = true; setRows((r) => r.map((x, j) => (j === i ? { ...x, warmup: !x.warmup } : x))) }
  const swap = (slot: string, alt: string) => {
    dirty.current = true
    const x = exOf(slot)
    const a = x.alternatives.find((y) => y.id === alt)
    setSwaps((s) => { const n = { ...s }; if (alt) n[slot] = alt; else delete n[slot]; return n })
    // A different exercise starts from its own last load.
    setRows((r) => r.map((row) => (row.slot === slot ? { ...row, kg: shown(a ? a.kg : x.kg, x.load_unit) } : row)))
  }
  const startOver = () => {
    localStorage.removeItem(draftKey(ws, sid)); localStorage.setItem(startKey(ws, sid), new Date().toISOString())
    dirty.current = false; setRows(blank(session)); setSwaps({}); setResumedAt(null); setMsg('Started again. The clock starts now.')
  }

  const submit = () => {
    setMsg(null)
    const sets = rows.filter((r) => r.reps.trim() !== '').map((r) => {
      const x = exOf(r.slot), alt = swaps[r.slot]
      return { exercise_id: alt ?? r.slot, set_number: r.set_number, kg: toStoredKg(Number(r.kg || 0), x.load_unit), reps: Number(r.reps),
        ...(alt ? { substitute_for: r.slot } : {}), ...(r.warmup ? { warmup: true } : {}) }
    })
    if (!sets.length) return setMsg('Fill in at least one set.')
    if (sets.some((s) => !Number.isFinite(s.kg) || s.kg < 0 || s.kg > 1000 || !Number.isInteger(s.reps) || s.reps < 0 || s.reps > 200))
      return setMsg('Check the numbers: loads from 0 to 1000 kg (2,204 lb) and whole reps from 0 to 200.')
    const stored = localStorage.getItem(key(ws, sid))
    const prev = stored ? (JSON.parse(stored) as { requestId: string; date: string }) : null
    const requestId = prev?.requestId ?? crypto.randomUUID()
    const date = prev?.date ?? today
    localStorage.setItem(key(ws, sid), JSON.stringify({ requestId, date, rows, swaps }))
    start(async () => {
      try {
        const r = await logWorkout(ws, requestId, sid, date, sets, localStorage.getItem(startKey(ws, sid)))
        if (!r.ok) return setMsg(r.error)
        for (const k of [key, startKey, draftKey]) localStorage.removeItem(k(ws, sid))
        dirty.current = false
        router.refresh()
        setRows(blank(session)); setSwaps({}); setResumedAt(null)
        setMsg('Workout saved. Nice work.')
      } catch {
        setMsg('No connection. Your workout is kept on this phone. Press Save again when you are back online.')
      }
    })
  }

  // An alternative already prescribed in this session, or already chosen for another exercise, is not offered.
  const taken = (slot: string) => new Set([...session.exercises.map((x) => x.exercise_id), ...Object.entries(swaps).filter(([s]) => s !== slot).map(([, a]) => a)])

  // Prescription tiles: the same tones as the coach's exercise page, so a client reads them at a glance.
  const RX_TONE = { sets: 'used', load: 'equip', effort: 'cat', rest: 'core', tempo: 'equip' } as const

  return (
    <div className="logger">
      <div className="card lxsession">
        <label htmlFor="session">Session</label>
        <select id="session" value={sid} onChange={(e) => setSid(e.target.value)}>
          {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}{s.id === suggested ? ' (next up)' : ''}</option>)}
        </select>
        <p className="small muted lxcount">{session.exercises.length} exercise{session.exercises.length === 1 ? '' : 's'} · {rows.length} sets</p>
        {resumedAt ? (
          <div className="resume" role="status">
            <span>You started this session earlier. Your sets from {timeLabel(resumedAt)} are kept on this phone.</span>
            <button type="button" className="link small" onClick={startOver}>Start over</button>
          </div>
        ) : null}
      </div>
      {session.exercises.map((x, n) => {
        const alt = x.alternatives.find((a) => a.id === swaps[x.exercise_id]) ?? null
        const name = alt ? alt.name : x.name
        const cues = alt ? alt.cues : x.cues
        const video = alt ? alt.video : x.video
        const motion = alt ? alt.motion : x.motion
        const last = alt ? alt.last : x.last
        const muscle = alt ? alt.muscle : x.muscle
        const equipment = alt ? alt.equipment : x.equipment
        const tone = muscle ? toneOf(muscle) : 'full'
        const unit = x.load_unit
        const usable = x.alternatives.filter((a) => a.id === swaps[x.exercise_id] || !taken(x.exercise_id).has(a.id))
        const cueLines = cues ? toLines(cues) : []
        return (
          <section key={x.exercise_id} className={`card logex tn-${tone}`} aria-label={name}>
            <div className="lxhead">
              <span className="lxnum" aria-hidden="true">{n + 1}</span>
              <div className="lxtitle">
                <h3>{name}{alt ? <span className="small muted"> instead of {x.name}</span> : null}</h3>
                {muscle || equipment ? (
                  <span className="exmeta small muted">{muscle ? <span className={`mtag sm tn-${tone}`}>{cap(muscle)}</span> : null}{equipment ? <span>{cap(equipment)}</span> : null}</span>
                ) : null}
              </div>
            </div>
            <dl className="exfacts rxfacts">
              {rxFacts({ ...x, start_kg: null }).map((f) => (
                <div key={f.key} className={`fact tn-${f.key === 'sets' ? tone : RX_TONE[f.key]}`}><dt>{f.label}</dt><dd>{f.value}</dd></div>
              ))}
              <div className="fact tn-src"><dt>Last time</dt><dd>{last
                ? <>{last.sets.map((s) => `${fromStoredKg(s.kg, unit)} ${unit} × ${s.reps}`).join(', ')}<span className="sub">{dayLabel(last.date)}</span></>
                : <span className="sub lxnone">No earlier result</span>}</dd></div>
            </dl>
            {x.note || cueLines.length ? (
              <div className="exnotes-view lxnotes">
                {x.note ? (
                  <section className="notebox coachnote-box" aria-label="From your coach">
                    <h4>From your coach</h4>
                    <p>{x.note}</p>
                  </section>
                ) : null}
                {cueLines.length ? (
                  <section className="notebox cues" aria-label="Coaching cues">
                    <h4>Coaching cues</h4>
                    <ul className="cuelist">{cueLines.map((c, i) => <li key={i}>{c}</li>)}</ul>
                  </section>
                ) : null}
              </div>
            ) : null}
            {motion ? <MotionPlayer key={motion} ws={ws} asset={motion} name={name} compact /> : null}
            {video ? <p className="small" style={{ margin: '2px 0 0' }}><a href={video} target="_blank" rel="noopener noreferrer">Watch how it&apos;s done</a></p> : null}
            <p className="small lxlib"><Link href={`/c/${ws}/train/library/${alt ? alt.id : x.exercise_id}`}>Muscles worked and similar exercises</Link></p>
            {usable.length ? (
              <div className="swap">
                <label className="small" htmlFor={`swap-${x.exercise_id}`}>Exercise to do</label>
                <select id={`swap-${x.exercise_id}`} value={swaps[x.exercise_id] ?? ''} onChange={(e) => swap(x.exercise_id, e.target.value)}>
                  <option value="">{x.name} (planned)</option>
                  {usable.map((a) => <option key={a.id} value={a.id}>{a.name} (coach&apos;s alternative)</option>)}
                </select>
              </div>
            ) : null}
            <div className="setgrid">
              <div className="sets small muted sethead" aria-hidden="true"><span>Set</span><span>{unit}</span><span>Reps</span><span>Warm-up</span></div>
              {rows.map((r, i) => r.slot !== x.exercise_id ? null : (
                <div className={`sets${r.reps.trim() !== '' ? ' done' : ''}`} key={i}>
                  <span>{r.set_number}</span>
                  <input aria-label={`${name} set ${r.set_number} ${unit}`} inputMode="decimal" type="number" min={0} max={unit === 'lb' ? 2204 : 1000} step={unit === 'lb' ? 1 : 0.5} value={r.kg} onChange={(e) => update(i, 'kg', e.target.value)} />
                  <input aria-label={`${name} set ${r.set_number} reps`} inputMode="numeric" type="number" min={0} max={200} step={1} value={r.reps} onChange={(e) => update(i, 'reps', e.target.value)} />
                  <label className="wu"><input type="checkbox" checked={!!r.warmup} onChange={() => toggleWarmup(i)} aria-label={`${name} set ${r.set_number} is a warm-up`} /></label>
                </div>
              ))}
            </div>
          </section>
        )
      })}
      <div className="card lxsave">
        <p className="small muted">Leave reps empty for a set you skipped. What you type is kept on this phone until you save.</p>
        <p role="status" aria-live="polite">{msg}</p>
        <button className="btn" type="button" disabled={pending} onClick={submit}>{pending ? 'Saving…' : 'Save workout'}</button>
      </div>
    </div>
  )
}
