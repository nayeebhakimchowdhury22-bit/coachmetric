'use client'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { logWorkout } from '@/app/actions/client'
import { MotionPlayer } from '@/components/MotionPlayer'
import { DemoVideo } from '@/components/DemoVideo'
import { fromStoredKg, toStoredKg, rxFacts, usableDraft, doneText, entryUnit, toEntry, wasDone, type DraftRow, type LoadUnit, type EffortKind } from '@/lib/app/plan'
import { toLines, toneOf, cap } from '@/lib/app/exercises'
import type { Unit } from '@/lib/app/weekly'
import { changeSince, type Change } from '@/lib/app/outcome'
import { usePhone } from '@/components/client/use-phone'
import { ActiveWorkout, SessionList } from '@/components/client/ActiveWorkout'
import { WorkoutCard } from '@/components/client/WorkoutCard'

export type Past = { date: string; top: { kg: number; reps: number; seconds: number | null }; sets: { kg: number; reps: number; seconds: number | null }[] }
type Last = { date: string; sets: { kg: number; reps: number; seconds?: number | null }[] } | null
export type Alt = { id: string; name: string; muscle?: string | null; equipment?: string | null; cues: string | null; own_cues?: boolean; video: string | null; motion?: string | null; demo_video?: { id: string; channel: string } | null; kg: number | null; last: Last; history?: Past[] }
export type SessionExercise = {
  exercise_id: string; name: string; sets: number; rep_low: number; rep_high: number; kg: number | null
  muscle?: string | null; equipment?: string | null
  id?: undefined // an alternative has one; the planned exercise is known by exercise_id
  cues?: string | null; own_cues?: boolean; video?: string | null; motion?: string | null; demo_video?: { id: string; channel: string } | null
  load_unit: LoadUnit; effort_kind: EffortKind | null; effort: number | null; rest_seconds: number | null; tempo: string | null; note: string | null; unit?: Unit; per_side?: boolean
  alternatives: Alt[]; last: Last; history?: Past[]
}
export type Session = { id: string; name: string; exercises: SessionExercise[] }
type SetRow = DraftRow
export type Finished = { id: string; exercises: number; sets: number; lines: { name: string; sets: string; change: Change }[] }
type Swaps = Record<string, string>

const key = (ws: string, session: string) => `cm-workout:${ws}:${session}`
// When this session was opened on this phone, so the coach sees how long it took. Cleared once saved.
const startKey = (ws: string, session: string) => `cm-workout-start:${ws}:${session}`
// Sets typed so far, so a workout interrupted by a call, a closed tab or a flat battery can be picked up again.
const draftKey = (ws: string, session: string) => `cm-workout-draft:${ws}:${session}`
// Which sets the client ticked off with "Log set", so the set bar knows where they are. Display only:
// saving still sends every set with reps, exactly as before.
const doneKey = (ws: string, session: string) => `cm-workout-done:${ws}:${session}`
// When the current rest ends, so a call or a locked phone doesn't restart it.
const restKey = (ws: string, session: string) => `cm-workout-rest:${ws}:${session}`
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

const dayLabel = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
// How a set is typed: reps, seconds for a hold, minutes for cardio. A row's `reps` holds whichever it is.
const entry = (x: SessionExercise) => entryUnit(x.unit, x.rep_low)
const ENTRY_LABEL = { reps: 'reps', s: 'seconds', min: 'minutes' } as const
const shown = (kg: number | null, unit: LoadUnit) => (kg === null ? '' : String(fromStoredKg(kg, unit)))

// Logs one session. The request id is made once and kept on this device until the server
// confirms, so pressing Save again after a dropped connection never creates a second workout.
export function WorkoutLogger({ ws, today, sessions, suggested, chosen }: { ws: string; today: string; sessions: Session[]; suggested: string; chosen?: string }) {
  const router = useRouter()
  // Phones browse sessions on the Train tab and perform one on its own screen (?session=). Wider screens keep both
  // on one page. Until the width is known nothing is read, so a glance at the list never starts a session's clock.
  const phone = usePhone()
  const picked = !!chosen && sessions.some((s) => s.id === chosen)
  const active = phone !== null && (!phone || picked)
  const [sid, setSid] = useState(picked ? chosen! : suggested)
  const session = sessions.find((s) => s.id === sid)!
  const blank = (s: Session): SetRow[] => s.exercises.flatMap((x) => Array.from({ length: x.sets }, (_, i) => ({
    slot: x.exercise_id, set_number: i + 1, kg: shown(x.kg, x.load_unit),
    // On a phone the target is only a hint in an empty box; a rep counts once the client enters it.
    reps: phone ? '' : toEntry(x.rep_high, entry(x)),
  })))
  const [rows, setRows] = useState<SetRow[]>(() => blank(session))
  const [swaps, setSwaps] = useState<Swaps>({})
  const [resumedAt, setResumedAt] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [done, setDone] = useState<number[]>([])
  const [restEnd, setRestEnd] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [ready, setReady] = useState(false)
  const [unsent, setUnsent] = useState(false)
  const [finished, setFinished] = useState<Finished | null>(null)
  // How long the current rest is in all, so it can be drawn as a line. Not known for a rest picked up after a reload.
  const [restTotal, setRestTotal] = useState<number | null>(null)
  const [kept, setKept] = useState<Record<string, 'unsent' | 'open'>>({})
  const dirty = useRef(false)
  const slots = (s: Session) => s.exercises.map((x) => ({ exercise_id: x.exercise_id, alternatives: x.alternatives.map((a) => a.id) }))

  // Open the session in progress on this phone, unless the person picked one.
  useEffect(() => {
    if (phone === null) return
    if (phone) {
      // The list only says which sessions have sets kept on this phone.
      const k: Record<string, 'unsent' | 'open'> = {}
      for (const s of sessions) {
        if (localStorage.getItem(key(ws, s.id))) k[s.id] = 'unsent'
        else if (usableDraft(localStorage.getItem(draftKey(ws, s.id)), Date.now(), slots(s))) k[s.id] = 'open'
      }
      setKept(k)
      return
    }
    if (chosen) return
    let best: { id: string; at: number } | null = null
    for (const s of sessions) {
      const d = usableDraft(localStorage.getItem(draftKey(ws, s.id)), Date.now(), slots(s))
      if (d && (!best || Date.parse(d.savedAt) > best.at)) best = { id: s.id, at: Date.parse(d.savedAt) }
    }
    if (best && best.id !== sid) setSid(best.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone])

  useEffect(() => {
    if (!active) return
    dirty.current = false
    const s = sessions.find((x) => x.id === sid)!
    const saved = localStorage.getItem(key(ws, sid))
    const draft = usableDraft(localStorage.getItem(draftKey(ws, sid)), Date.now(), slots(s))
    setResumedAt(null); setUnsent(!!saved)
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
    try {
      const d = JSON.parse(localStorage.getItem(doneKey(ws, sid)) ?? '[]')
      setDone(saved || draft ? (Array.isArray(d) ? d.filter((n: unknown) => Number.isInteger(n)) : []) : [])
    } catch { setDone([]) }
    const rest = Number(localStorage.getItem(restKey(ws, sid)))
    setNow(Date.now()); setRestEnd(rest > Date.now() ? rest : null)
    setReady(true)
    const started = localStorage.getItem(startKey(ws, sid))
    if (!started || Date.now() - Date.parse(started) > 6 * 3600 * 1000) localStorage.setItem(startKey(ws, sid), new Date().toISOString())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, sid, active, phone])

  // Keep what has been typed on this phone after every change.
  useEffect(() => {
    if (!dirty.current) return
    localStorage.setItem(draftKey(ws, sid), JSON.stringify({ v: 1, savedAt: new Date().toISOString(), rows, swaps }))
  }, [ws, sid, rows, swaps, done])

  // Written only when the client ticks a set, never on load, so opening the page cannot wipe it.
  useEffect(() => { if (dirty.current) localStorage.setItem(doneKey(ws, sid), JSON.stringify(done)) }, [ws, sid, done])

  // Rest timer: ticks while running, buzzes once at the end.
  useEffect(() => {
    if (!ready) return
    if (restEnd === null) localStorage.removeItem(restKey(ws, sid)); else localStorage.setItem(restKey(ws, sid), String(restEnd))
  }, [ws, sid, ready, restEnd])
  useEffect(() => {
    if (restEnd === null) return
    const t = setInterval(() => {
      const n = Date.now()
      setNow(n)
      if (n >= restEnd) { setRestEnd(null); try { navigator.vibrate?.(200) } catch { /* not supported */ } }
    }, 250)
    return () => clearInterval(t)
  }, [restEnd])

  const exOf = (slot: string) => session.exercises.find((x) => x.exercise_id === slot)!
  const update = (i: number, field: 'kg' | 'reps', v: string) => { 
    dirty.current = true
    setRows((r) => r.map((x, j) => (j === i ? { ...x, [field]: v }
      // On a phone a new weight carries on to the sets still to do that had the same weight.
      : phone && field === 'kg' && j > i && x.slot === r[i]!.slot && !done.includes(j) && x.reps === '' && x.kg === r[i]!.kg ? { ...x, kg: v } : x)))
  }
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
    for (const k of [draftKey, doneKey, ...(phone ? [key] : [])]) localStorage.removeItem(k(ws, sid)); setUnsent(false); localStorage.setItem(startKey(ws, sid), new Date().toISOString())
    dirty.current = false; setRows(blank(session)); setSwaps({}); setDone([]); setRestEnd(null); setResumedAt(null); setMsg('Started again. The clock starts now.')
  }

  const submit = () => {
    setMsg(null)
    const sets = rows.filter((r) => r.reps.trim() !== '').map((r) => {
      const x = exOf(r.slot), alt = swaps[r.slot], u = entry(x), amount = Number(r.reps)
      return { exercise_id: alt ?? r.slot, set_number: r.set_number, kg: u === 'reps' ? toStoredKg(Number(r.kg || 0), x.load_unit) : 0, reps: u === 'reps' ? amount : 0,
        ...(u === 'reps' ? {} : { seconds: Math.round(amount * (u === 'min' ? 60 : 1)) }),
        ...(alt ? { substitute_for: r.slot } : {}), ...(r.warmup ? { warmup: true } : {}) }
    })
    if (!sets.length) return setMsg('Fill in at least one set.')
    if (sets.some((s) => s.seconds !== undefined && !(s.seconds >= 1 && s.seconds <= 7200))) return setMsg('Check the times: from 1 second to 120 minutes. Leave a set empty if you skipped it.')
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
        for (const k of [key, startKey, draftKey, doneKey, restKey]) localStorage.removeItem(k(ws, sid))
        dirty.current = false; setUnsent(false)
        // Compared with the results this screen opened with, before the refresh below makes today "last time".
        if (phone) setFinished({ id: r.id, exercises: new Set(sets.map((s) => s.exercise_id)).size, sets: sets.length, lines: session.exercises.flatMap((x) => {
          const alt = x.alternatives.find((a) => a.id === swaps[x.exercise_id])
          const mine = sets.filter((s) => (s.substitute_for ?? s.exercise_id) === x.exercise_id && !s.warmup && wasDone(s))
          return mine.length ? [{ name: (alt ?? x).name, sets: mine.map((s) => doneText(s, x.load_unit)).join(', '), change: changeSince(mine, (alt ?? x).last?.sets, x.load_unit) }] : []
        }) })
        router.refresh()
        setRows(blank(session)); setSwaps({}); setDone([]); setRestEnd(null); setResumedAt(null)
        setMsg('Workout saved. Nice work.')
      } catch {
        setUnsent(true)
        setMsg('No connection. Your workout is kept on this phone. Press Save again when you are back online.')
      }
    })
  }

  const info = useMemo(() => Object.fromEntries(sessions.map((s) => [s.id, { name: s.name, exercises: s.exercises.length, sets: s.exercises.reduce((a, x) => a + x.sets, 0), per: s.exercises.map((x) => x.sets) }])), [sessions])

  // An alternative already prescribed in this session, or already chosen for another exercise, is not offered.
  const taken = (slot: string) => new Set([...session.exercises.map((x) => x.exercise_id), ...Object.entries(swaps).filter(([s]) => s !== slot).map(([, a]) => a)])

  // Prescription tiles: the same tones as the coach's exercise page, so a client reads them at a glance.
  const RX_TONE = { sets: 'used', load: 'equip', effort: 'cat', rest: 'core', tempo: 'equip' } as const

  // The set bar works on the first set not yet logged, so one thumb can log a whole session.
  const cur = rows.findIndex((_, i) => !done.includes(i))
  const curRow = cur >= 0 ? rows[cur] : null
  const curEx = curRow ? exOf(curRow.slot) : null
  const curEntry = curEx ? entry(curEx) : 'reps'
  const curTimed = curEntry !== 'reps'
  const curAlt = curEx ? curEx.alternatives.find((a) => a.id === swaps[curEx.exercise_id]) ?? null : null
  const curName = curEx ? (curAlt ? curAlt.name : curEx.name) : ''
  const curLast = curEx ? (curAlt ? curAlt.last : curEx.last) : null
  const curOf = curRow ? rows.filter((r) => r.slot === curRow.slot) : []
  const curLastSet = curRow && curLast ? curLast.sets[curRow.set_number - 1] ?? null : null
  const step = (field: 'kg' | 'reps', dir: 1 | -1) => {
    if (cur < 0 || !curEx) return
    const inc = field === 'reps' ? (entry(curEx) === 's' ? 5 : 1) : curEx.load_unit === 'lb' ? 5 : 2.5
    const v = Math.max(0, Number(rows[cur][field] || 0) + dir * inc)
    update(cur, field, String(Math.round(v * 10) / 10))
  }
  const toggleDone = (i: number) => {
    dirty.current = true
    const was = done.includes(i)
    setDone((d) => (was ? d.filter((n) => n !== i) : [...d, i]))
    if (!was) {
      const x = exOf(rows[i].slot)
      // No rest set by the coach means the usual 90 seconds; a rest of 0 means none.
      const rest = x.rest_seconds ?? 90
      setNow(Date.now()); setRestEnd(rest > 0 ? Date.now() + rest * 1000 : null); setRestTotal(rest)
    }
  }
  const resting = restEnd !== null && restEnd > now
  const restLeft = resting ? Math.ceil((restEnd! - now) / 1000) : 0
  const jumpTo = (slot: string) => document.getElementById(`lx-${slot}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    <>
    {phone === false ? null : picked ? (
      <ActiveWorkout ws={ws} session={session} ready={ready} rows={rows} done={done} swaps={swaps} update={update} toggleDone={toggleDone} toggleWarmup={toggleWarmup} swap={swap}
        offered={(x) => x.alternatives.filter((a) => a.id === swaps[x.exercise_id] || !taken(x.exercise_id).has(a.id))}
        startOver={startOver} submit={submit} pending={pending} msg={msg} resumedAt={resumedAt} unsent={unsent} finished={finished}
        resting={resting} restLeft={restLeft} restTotal={restTotal} addRest={() => { setRestEnd((e) => (e ?? Date.now()) + 15000); setRestTotal((t) => (t === null ? t : t + 15)) }} skipRest={() => setRestEnd(null)} />
    ) : (
      <div className="trainlead ph-only">
        <WorkoutCard ws={ws} state={{ kind: 'next', session: suggested, when: 'Next session', href: `/c/${ws}/train?session=${suggested}` }} sessions={info} />
        <SessionList ws={ws} sessions={sessions.map((s) => ({ id: s.id, ...info[s.id]! }))} suggested={suggested} state={kept} />
      </div>
    )}
    {phone === true ? null : <div className="logger dk-only">
      <div className="card lxsession">
        <label htmlFor="session">Session</label>
        <select id="session" value={sid} onChange={(e) => setSid(e.target.value)}>
          {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}{s.id === suggested ? ' (next up)' : ''}</option>)}
        </select>
        <p className="small muted lxcount">{session.exercises.length} exercise{session.exercises.length === 1 ? '' : 's'} · {done.length} of {rows.length} sets logged</p>
        <div className="lxprog" aria-hidden="true"><span style={{ width: `${rows.length ? (done.length / rows.length) * 100 : 0}%` }} /></div>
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
        const demoVideo = alt ? alt.demo_video : x.demo_video
        const last = alt ? alt.last : x.last
        const muscle = alt ? alt.muscle : x.muscle
        const equipment = alt ? alt.equipment : x.equipment
        const tone = muscle ? toneOf(muscle) : 'full'
        const unit = x.load_unit
        const timed = entry(x) !== 'reps'
        const usable = x.alternatives.filter((a) => a.id === swaps[x.exercise_id] || !taken(x.exercise_id).has(a.id))
        const cueLines = cues ? toLines(cues) : []
        return (
          <section key={x.exercise_id} id={`lx-${x.exercise_id}`} className={`card logex tn-${tone}${curRow?.slot === x.exercise_id ? ' is-current' : ''}`} aria-label={name}>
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
                ? <>{last.sets.map((s) => doneText(s, unit)).join(', ')}<span className="sub">{dayLabel(last.date)}</span></>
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
            {motion ? <MotionPlayer key={motion} ws={ws} asset={motion} name={name} compact /> : demoVideo ? <DemoVideo key={demoVideo.id} video={demoVideo.id} channel={demoVideo.channel} name={name} compact /> : null}
            {video ? <p className="small" style={{ margin: '2px 0 0' }}><a href={video} target="_blank" rel="noopener noreferrer">Watch how it&apos;s done</a></p> : null}
            <p className="small lxlib"><Link href={`/c/${ws}/train/library/${alt ? alt.id : x.exercise_id}`}>How to do it, muscles worked and similar exercises</Link></p>
            {usable.length ? (
              <div className="swap">
                <label className="small" htmlFor={`swap-${x.exercise_id}`}>Exercise to do</label>
                <select id={`swap-${x.exercise_id}`} value={swaps[x.exercise_id] ?? ''} onChange={(e) => swap(x.exercise_id, e.target.value)}>
                  <option value="">{x.name} (planned)</option>
                  {usable.map((a) => <option key={a.id} value={a.id}>{a.name} (coach&apos;s alternative)</option>)}
                </select>
              </div>
            ) : null}
            <div className={`setgrid${timed ? ' timed' : ''}`}>
              <div className="sets small muted sethead" aria-hidden="true"><span>Set</span>{timed ? null : <span>{unit}</span>}<span>{cap(ENTRY_LABEL[entry(x)])}</span><span>Warm-up</span><span>Done</span></div>
              {rows.map((r, i) => r.slot !== x.exercise_id ? null : (
                <div className={`sets${done.includes(i) ? ' done' : ''}${i === cur ? ' current' : ''}`} key={i}>
                  <span>{r.set_number}</span>
                  {timed ? null : <input aria-label={`${name} set ${r.set_number} ${unit}`} inputMode="decimal" type="number" min={0} max={unit === 'lb' ? 2204 : 1000} step={unit === 'lb' ? 1 : 0.5} value={r.kg} onChange={(e) => update(i, 'kg', e.target.value)} />}
                  <input aria-label={`${name} set ${r.set_number} ${ENTRY_LABEL[entry(x)]}`} inputMode={entry(x) === 'min' ? 'decimal' : 'numeric'} type="number" min={0} max={timed ? 7200 : 200} step={entry(x) === 'min' ? 0.5 : 1} value={r.reps} onChange={(e) => update(i, 'reps', e.target.value)} />
                  <label className="wu"><input type="checkbox" checked={!!r.warmup} onChange={() => toggleWarmup(i)} aria-label={`${name} set ${r.set_number} is a warm-up`} /></label>
                  <button type="button" className="lxtick" aria-pressed={done.includes(i)} aria-label={`${name} set ${r.set_number} logged`} onClick={() => toggleDone(i)}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5l3.2 3.2L15 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                </div>
              ))}
            </div>
          </section>
        )
      })}
      <div className={`lxbar${resting ? ' is-resting' : ''}`} role="region" aria-label="Current set">
        {resting ? (
          <>
            <div className="lxrest" role="timer" aria-live="off">
              <span className="small muted">Rest</span>
              <strong>{clock(restLeft)}</strong>
              {curRow && curEx ? <span className="small muted">Next: {curName}, set {curRow.set_number}</span> : <span className="small muted">That was the last set</span>}
            </div>
            <div className="lxbtns">
              <button type="button" className="btn secondary" onClick={() => setRestEnd((e) => (e ?? Date.now()) + 15000)}>+15 s</button>
              <button type="button" className="btn" onClick={() => setRestEnd(null)}>Skip rest</button>
            </div>
          </>
        ) : curRow && curEx ? (
          <>
            <div className="lxbar-top">
              <button type="button" className="lxbar-name" onClick={() => jumpTo(curEx.exercise_id)}>
                <strong>{curName}</strong>
                <span className="small muted">Set {curRow.set_number} of {curOf.length}{curLastSet ? ` · last time ${doneText(curLastSet, curEx.load_unit)}` : ''}</span>
              </button>
            </div>
            <div className="lxsteps">
              {curTimed ? null : <div className="lxstep">
                <button type="button" aria-label={`Less weight`} onClick={() => step('kg', -1)}>−</button>
                <label><input aria-label={`Weight for the current set, in ${curEx.load_unit}`} inputMode="decimal" type="number" min={0} step={curEx.load_unit === 'lb' ? 1 : 0.5} placeholder="0" value={curRow.kg} onChange={(e) => update(cur, 'kg', e.target.value)} /><span>{curEx.load_unit}</span></label>
                <button type="button" aria-label={`More weight`} onClick={() => step('kg', 1)}>+</button>
              </div>}
              <div className="lxstep">
                <button type="button" aria-label={curTimed ? 'Less time' : 'One rep fewer'} onClick={() => step('reps', -1)}>−</button>
                <label><input aria-label={curTimed ? `Time for the current set, in ${ENTRY_LABEL[curEntry]}` : 'Reps for the current set'} inputMode={curEntry === 'min' ? 'decimal' : 'numeric'} type="number" min={0} step={curEntry === 'min' ? 0.5 : 1} value={curRow.reps} onChange={(e) => update(cur, 'reps', e.target.value)} /><span>{curEntry === 's' ? 'sec' : curEntry}</span></label>
                <button type="button" aria-label={curTimed ? 'More time' : 'One more rep'} onClick={() => step('reps', 1)}>+</button>
              </div>
            </div>
            <button type="button" className="btn lxlog" onClick={() => toggleDone(cur)}>Log set</button>
          </>
        ) : (
          <div className="lxrest">
            <strong className="lxalldone">All {rows.length} sets logged</strong>
            <span className="small muted">Save to send this workout to your coach.</span>
          </div>
        )}
      </div>
      <div className="card lxsave">
        <p className="small muted">Leave reps empty for a set you skipped. Every set with reps is saved, ticked or not. What you type is kept on this phone until you save.</p>
        <p role="status" aria-live="polite">{msg}</p>
        <button className="btn" type="button" disabled={pending} onClick={submit}>{pending ? 'Saving…' : 'Save workout'}</button>
      </div>
    </div>}
    </>
  )
}
