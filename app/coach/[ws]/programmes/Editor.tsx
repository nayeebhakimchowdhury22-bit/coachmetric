'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveProgramme } from '@/app/actions/coaching'
import { fromStoredKg, toStoredKg, move, restText, REST_OPTIONS, type LoadUnit, type EffortKind, type Prescription } from '@/lib/app/plan'

type Ex = {
  uid: number; exercise_id: string; sets: string; rep_low: string; rep_high: string; load: string; load_unit: LoadUnit
  effort_kind: '' | EffortKind; effort: string; rest: string; tempo: string; alt1: string; alt2: string; note: string
}
type Sess = { uid: number; name: string; exercises: Ex[] }
export type EditorExercise = Prescription & { exercise_id: string; alternatives: string[]; note: string | null }
export type EditorInput = { programmeId: string | null; name: string; sessions: { name: string; exercises: EditorExercise[] }[] }
type LibraryItem = { id: string; name: string; muscle_group: string; archived_at?: string | null; animated?: boolean }

export function Editor({ ws, initial, library, liveVersion, defaultUnit = 'kg' }: { ws: string; initial: EditorInput; library: LibraryItem[]; liveVersion: number | null; defaultUnit?: LoadUnit }) {
  const router = useRouter()
  const nextId = useRef(0)
  const uid = () => ++nextId.current
  const blankEx = (): Ex => ({ uid: uid(), exercise_id: library.find((x) => !x.archived_at)?.id ?? '', sets: '3', rep_low: '8', rep_high: '12', load: '', load_unit: defaultUnit,
    effort_kind: '', effort: '', rest: '', tempo: '', alt1: '', alt2: '', note: '' })
  const fromInput = (e: EditorExercise): Ex => ({
    uid: uid(), exercise_id: e.exercise_id, sets: String(e.sets), rep_low: String(e.rep_low), rep_high: String(e.rep_high),
    load: e.start_kg === null ? '' : String(fromStoredKg(e.start_kg, e.load_unit)), load_unit: e.load_unit,
    effort_kind: e.effort_kind ?? '', effort: e.effort === null ? '' : String(Number(e.effort)), rest: e.rest_seconds === null ? '' : String(e.rest_seconds),
    tempo: e.tempo ?? '', alt1: e.alternatives[0] ?? '', alt2: e.alternatives[1] ?? '', note: e.note ?? '',
  })
  const [name, setName] = useState(initial.name)
  const [sessions, setSessions] = useState<Sess[]>(() => initial.sessions.length
    ? initial.sessions.map((s) => ({ uid: uid(), name: s.name, exercises: s.exercises.map(fromInput) }))
    : [{ uid: uid(), name: 'Day 1', exercises: [blankEx()] }])
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const setS = (i: number, f: (s: Sess) => Sess) => setSessions((all) => all.map((s, j) => (j === i ? f(s) : s)))
  const setE = (i: number, k: number, patch: Partial<Ex>) => setS(i, (s) => ({ ...s, exercises: s.exercises.map((e, j) => (j === k ? { ...e, ...patch } : e)) }))
  const exName = (id: string) => library.find((x) => x.id === id)?.name ?? 'exercise'
  const usable = (current: string) => library.filter((x) => !x.archived_at || x.id === current)

  const save = (publish: boolean) => {
    setMsg(null)
    const num = (v: string) => (v.trim() === '' ? null : Number(v))
    const payload = sessions.map((s) => ({
      name: s.name, exercises: s.exercises.map((e) => {
        const load = num(e.load)
        return {
          exercise_id: e.exercise_id, sets: Number(e.sets), rep_low: Number(e.rep_low), rep_high: Number(e.rep_high),
          start_kg: load === null || !Number.isFinite(load) ? load : toStoredKg(load, e.load_unit), load_unit: e.load_unit,
          effort_kind: e.effort_kind || null, effort: e.effort_kind ? num(e.effort) : null, rest_seconds: num(e.rest),
          tempo: e.tempo.trim() || null, alternatives: [e.alt1, e.alt2].filter(Boolean), note: e.note.trim() || null,
        }
      }),
    }))
    if (payload.some((s) => s.exercises.some((e) => e.start_kg !== null && !Number.isFinite(e.start_kg)))) return setMsg('Check the loads: numbers only.')
    start(async () => {
      try {
        const r = await saveProgramme(ws, initial.programmeId, name, payload, publish)
        if (!r.ok) return setMsg(r.error)
        setMsg(publish ? 'Published. Clients on an older version keep it until you assign this one.' : 'Draft saved.')
        if (!initial.programmeId) router.replace(`/coach/${ws}/programmes/${r.programmeId}`)
        else router.refresh()
      } catch { setMsg("We couldn't save. Check your connection and try again. Your changes are still here.") }
    })
  }

  return (
    <div className="planner">
      {liveVersion ? <p className="card notice small">Version {liveVersion} is live. Publishing creates version {liveVersion + 1}; workouts already logged keep the version they used.</p> : null}
      <label htmlFor="p-name">Programme name</label>
      <input id="p-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      {sessions.map((s, i) => (
        <section className="card plansession" key={s.uid} aria-label={`Session ${i + 1}: ${s.name}`}>
          <div className="spread">
            <label htmlFor={`s-${i}`} style={{ margin: 0 }}>Session {i + 1}</label>
            <span className="orderbtns">
              <button type="button" className="iconbtn" disabled={i === 0} aria-label={`Move session ${s.name || i + 1} earlier`} onClick={() => setSessions((a) => move(a, i, -1))}>↑</button>
              <button type="button" className="iconbtn" disabled={i === sessions.length - 1} aria-label={`Move session ${s.name || i + 1} later`} onClick={() => setSessions((a) => move(a, i, 1))}>↓</button>
              {sessions.length > 1 ? <button type="button" className="link small" onClick={() => setSessions((a) => a.filter((_, j) => j !== i))}>Remove session</button> : null}
            </span>
          </div>
          <input id={`s-${i}`} value={s.name} maxLength={40} onChange={(e) => setS(i, (x) => ({ ...x, name: e.target.value }))} />
          {s.exercises.map((e, k) => {
            const id = (f: string) => `${f}-${i}-${k}`
            const label = exName(e.exercise_id)
            return (
              <div key={e.uid} className="planex" role="group" aria-label={`Exercise ${k + 1}: ${label}`}>
                <div className="spread">
                  <label htmlFor={`e-${i}-${k}`} style={{ margin: 0 }}>Exercise {k + 1}</label>
                  <span className="orderbtns">
                    <button type="button" className="iconbtn" disabled={k === 0} aria-label={`Move ${label} up`} onClick={() => setS(i, (x) => ({ ...x, exercises: move(x.exercises, k, -1) }))}>↑</button>
                    <button type="button" className="iconbtn" disabled={k === s.exercises.length - 1} aria-label={`Move ${label} down`} onClick={() => setS(i, (x) => ({ ...x, exercises: move(x.exercises, k, 1) }))}>↓</button>
                    {s.exercises.length > 1 ? <button type="button" className="link small" onClick={() => setS(i, (x) => ({ ...x, exercises: x.exercises.filter((_, j) => j !== k) }))}>Remove exercise</button> : null}
                  </span>
                </div>
                <select id={`e-${i}-${k}`} value={e.exercise_id} onChange={(ev) => setE(i, k, { exercise_id: ev.target.value, alt1: e.alt1 === ev.target.value ? '' : e.alt1, alt2: e.alt2 === ev.target.value ? '' : e.alt2 })}>
                  {usable(e.exercise_id).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.muscle_group}){x.animated ? ' · animation' : ''}{x.archived_at ? ' (archived)' : ''}</option>)}
                </select>
                <div className="rxgrid">
                  <div className="f-sets"><label className="small" htmlFor={id('sets')}>Sets</label>
                    <input id={id('sets')} type="number" inputMode="numeric" min={1} max={10} value={e.sets} onChange={(ev) => setE(i, k, { sets: ev.target.value })} /></div>
                  <div className="f-from"><label className="small" htmlFor={id('rep_low')}>Reps from</label>
                    <input id={id('rep_low')} type="number" inputMode="numeric" min={1} max={100} value={e.rep_low} onChange={(ev) => setE(i, k, { rep_low: ev.target.value })} /></div>
                  <div className="f-to"><label className="small" htmlFor={id('rep_high')}>Reps to</label>
                    <input id={id('rep_high')} type="number" inputMode="numeric" min={1} max={100} value={e.rep_high} onChange={(ev) => setE(i, k, { rep_high: ev.target.value })} /></div>
                  <div className="f-load"><label className="small" htmlFor={id('load')}>Starting load</label>
                    <span className="withunit">
                      <input id={id('load')} type="number" inputMode="decimal" min={0} step={0.5} value={e.load} placeholder="Optional" onChange={(ev) => setE(i, k, { load: ev.target.value })} />
                      <select aria-label={`Load unit for ${label}`} value={e.load_unit} onChange={(ev) => setE(i, k, { load_unit: ev.target.value as LoadUnit })}>
                        <option value="kg">kg</option><option value="lb">lb</option>
                      </select>
                    </span></div>
                  <div className="f-rest"><label className="small" htmlFor={id('rest')}>Rest</label>
                    <select id={id('rest')} value={e.rest} onChange={(ev) => setE(i, k, { rest: ev.target.value })}>
                      <option value="">Not set</option>
                      {[...new Set([...REST_OPTIONS.map(String), ...(e.rest ? [e.rest] : [])])].map(Number).sort((a, b) => a - b)
                        .map((r) => <option key={r} value={String(r)}>{r === 0 ? 'No rest' : restText(r)}</option>)}
                    </select></div>
                  <div className="f-effort"><label className="small" htmlFor={id('effort_kind')}>Effort</label>
                    <span className="withunit">
                      <select id={id('effort_kind')} value={e.effort_kind} onChange={(ev) => setE(i, k, { effort_kind: ev.target.value as Ex['effort_kind'], effort: ev.target.value ? e.effort || (ev.target.value === 'rpe' ? '8' : '2') : '' })}>
                        <option value="">No target</option><option value="rpe">RPE</option><option value="rir">Reps in reserve</option>
                      </select>
                      {e.effort_kind ? <input aria-label={e.effort_kind === 'rpe' ? `RPE for ${label}` : `Reps in reserve for ${label}`} type="number" inputMode="decimal" min={0} max={10} step={0.5}
                        value={e.effort} onChange={(ev) => setE(i, k, { effort: ev.target.value })} /> : null}
                    </span></div>
                  <div className="f-tempo"><label className="small" htmlFor={id('tempo')}>Tempo</label>
                    <input id={id('tempo')} value={e.tempo} maxLength={7} placeholder="e.g. 3-1-X-0" autoCapitalize="characters" onChange={(ev) => setE(i, k, { tempo: ev.target.value })} /></div>
                </div>
                <details className="rxmore" open={!!(e.alt1 || e.alt2 || e.note) || undefined}>
                  <summary>Alternatives and note{e.alt1 || e.alt2 ? ` (${[e.alt1, e.alt2].filter(Boolean).length} alternative${e.alt1 && e.alt2 ? 's' : ''})` : ''}</summary>
                  <div className="rxgrid two">
                    {(['alt1', 'alt2'] as const).map((f, n) => (
                      <div key={f}><label className="small" htmlFor={id(f)}>Alternative {n + 1}</label>
                        <select id={id(f)} value={e[f]} onChange={(ev) => setE(i, k, { [f]: ev.target.value })}>
                          <option value="">None</option>
                          {usable(e[f]).filter((x) => x.id !== e.exercise_id && x.id !== (f === 'alt1' ? e.alt2 : e.alt1))
                            .map((x) => <option key={x.id} value={x.id}>{x.name}{x.animated ? ' · animation' : ''}{x.archived_at ? ' (archived)' : ''}</option>)}
                        </select></div>
                    ))}
                  </div>
                  <label className="small" htmlFor={id('note')}>Note for the client</label>
                  <input id={id('note')} value={e.note} maxLength={200} placeholder="An instruction, such as 'Pause each rep on the chest.'" onChange={(ev) => setE(i, k, { note: ev.target.value })} />
                  <p className="small muted" style={{ margin: '4px 0 0' }}>Clients can swap to an alternative when they log. The note is shown with the exercise.</p>
                </details>
              </div>
            )
          })}
          {s.exercises.length < 12 ? <button type="button" className="btn small secondary" style={{ marginTop: 12 }} onClick={() => setS(i, (x) => ({ ...x, exercises: [...x.exercises, blankEx()] }))}>Add exercise</button> : null}
        </section>
      ))}
      {sessions.length < 7 ? <button type="button" className="btn small secondary" onClick={() => setSessions((a) => [...a, { uid: uid(), name: `Day ${a.length + 1}`, exercises: [blankEx()] }])}>Add session</button> : null}
      <p role="status" aria-live="polite">{msg}</p>
      <div className="row">
        <button className="btn secondary" type="button" disabled={pending} onClick={() => save(false)}>Save draft</button>
        <button className="btn" type="button" disabled={pending} onClick={() => save(true)}>Publish</button>
      </div>
    </div>
  )
}
