'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveProgramme } from '@/app/actions/coaching'

type Ex = { exercise_id: string; sets: string; rep_low: string; rep_high: string; start_kg: string }
type Sess = { name: string; exercises: Ex[] }
export type EditorInput = { programmeId: string | null; name: string; sessions: { name: string; exercises: { exercise_id: string; sets: number; rep_low: number; rep_high: number; start_kg: number | null }[] }[] }

export function Editor({ ws, initial, library, liveVersion }: { ws: string; initial: EditorInput; library: { id: string; name: string; muscle_group: string; archived_at?: string | null }[]; liveVersion: number | null }) {
  const router = useRouter()
  const blankEx = (): Ex => ({ exercise_id: library.find((x) => !x.archived_at)?.id ?? '', sets: '3', rep_low: '8', rep_high: '12', start_kg: '' })
  const [name, setName] = useState(initial.name)
  const [sessions, setSessions] = useState<Sess[]>(() => initial.sessions.length
    ? initial.sessions.map((s) => ({ name: s.name, exercises: s.exercises.map((e) => ({ exercise_id: e.exercise_id, sets: String(e.sets), rep_low: String(e.rep_low), rep_high: String(e.rep_high), start_kg: e.start_kg === null ? '' : String(e.start_kg) })) }))
    : [{ name: 'Day 1', exercises: [blankEx()] }])
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const setS = (i: number, f: (s: Sess) => Sess) => setSessions((all) => all.map((s, j) => (j === i ? f(s) : s)))
  const setE = (i: number, k: number, field: keyof Ex, v: string) => setS(i, (s) => ({ ...s, exercises: s.exercises.map((e, j) => (j === k ? { ...e, [field]: v } : e)) }))

  const save = (publish: boolean) => {
    setMsg(null)
    const payload = sessions.map((s) => ({
      name: s.name, exercises: s.exercises.map((e) => ({ exercise_id: e.exercise_id, sets: Number(e.sets), rep_low: Number(e.rep_low), rep_high: Number(e.rep_high), start_kg: e.start_kg.trim() === '' ? null : Number(e.start_kg) })),
    }))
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
    <div>
      {liveVersion ? <p className="card notice small">Version {liveVersion} is live. Publishing creates version {liveVersion + 1}; workouts already logged keep the version they used.</p> : null}
      <label htmlFor="p-name">Programme name</label>
      <input id="p-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      {sessions.map((s, i) => (
        <section className="card" key={i}>
          <div className="spread">
            <label htmlFor={`s-${i}`} style={{ margin: 0 }}>Session {i + 1}</label>
            {sessions.length > 1 ? <button type="button" className="link small" onClick={() => setSessions((a) => a.filter((_, j) => j !== i))}>Remove session</button> : null}
          </div>
          <input id={`s-${i}`} value={s.name} maxLength={40} onChange={(e) => setS(i, (x) => ({ ...x, name: e.target.value }))} />
          {s.exercises.map((e, k) => (
            <div key={k} style={{ borderTop: '1px solid var(--line)', marginTop: 12, paddingTop: 12 }}>
              <label htmlFor={`e-${i}-${k}`}>Exercise {k + 1}</label>
              <select id={`e-${i}-${k}`} value={e.exercise_id} onChange={(ev) => setE(i, k, 'exercise_id', ev.target.value)}>
                {library.filter((x) => !x.archived_at || x.id === e.exercise_id).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.muscle_group}){x.archived_at ? ' (archived)' : ''}</option>)}
              </select>
              <div className="grid2" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginTop: 8 }}>
                {(['sets', 'rep_low', 'rep_high', 'start_kg'] as const).map((f) => (
                  <div key={f}>
                    <label className="small" htmlFor={`${f}-${i}-${k}`}>{{ sets: 'Sets', rep_low: 'Reps from', rep_high: 'Reps to', start_kg: 'Start kg' }[f]}</label>
                    <input id={`${f}-${i}-${k}`} type="number" inputMode="decimal" min={0} value={e[f]} onChange={(ev) => setE(i, k, f, ev.target.value)} placeholder={f === 'start_kg' ? 'Optional' : ''} />
                  </div>
                ))}
              </div>
              {s.exercises.length > 1 ? <button type="button" className="link small" onClick={() => setS(i, (x) => ({ ...x, exercises: x.exercises.filter((_, j) => j !== k) }))}>Remove exercise</button> : null}
            </div>
          ))}
          {s.exercises.length < 12 ? <button type="button" className="btn small secondary" style={{ marginTop: 12 }} onClick={() => setS(i, (x) => ({ ...x, exercises: [...x.exercises, blankEx()] }))}>Add exercise</button> : null}
        </section>
      ))}
      {sessions.length < 7 ? <button type="button" className="btn small secondary" onClick={() => setSessions((a) => [...a, { name: `Day ${a.length + 1}`, exercises: [blankEx()] }])}>Add session</button> : null}
      <p role="status" aria-live="polite">{msg}</p>
      <div className="row">
        <button className="btn secondary" type="button" disabled={pending} onClick={() => save(false)}>Save draft</button>
        <button className="btn" type="button" disabled={pending} onClick={() => save(true)}>Publish</button>
      </div>
    </div>
  )
}
