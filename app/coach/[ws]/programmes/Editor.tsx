'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveProgramme } from '@/app/actions/coaching'
import { fromStoredKg, toStoredKg, move, restText, REST_OPTIONS, repsText, type LoadUnit, type EffortKind, type Prescription } from '@/lib/app/plan'
import { sessionTone, sessionMinutes, totalSets } from '@/lib/app/programmes'
import { toneOf, cap } from '@/lib/app/exercises'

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
  const [folded, setFolded] = useState<Set<number>>(() => new Set())
  const fold = (u: number) => setFolded((f) => { const n = new Set(f); if (n.has(u)) n.delete(u); else n.add(u); return n })

  const setS = (i: number, f: (s: Sess) => Sess) => setSessions((all) => all.map((s, j) => (j === i ? f(s) : s)))
  const setE = (i: number, k: number, patch: Partial<Ex>) => setS(i, (s) => ({ ...s, exercises: s.exercises.map((e, j) => (j === k ? { ...e, ...patch } : e)) }))
  const byId = new Map(library.map((x) => [x.id, x]))
  const exName = (id: string) => byId.get(id)?.name ?? 'exercise'
  const usable = (current: string) => library.filter((x) => !x.archived_at || x.id === current)
  // The exercise list grouped by muscle group, so a long library is quick to scan.
  const grouped = (items: LibraryItem[]) => {
    const g = new Map<string, LibraryItem[]>()
    for (const x of items) { const k = cap(x.muscle_group || 'other'); if (!g.has(k)) g.set(k, []); g.get(k)!.push(x) }
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }
  const optLabel = (x: LibraryItem) => `${x.name}${x.animated ? ' · animation' : ''}${x.archived_at ? ' (archived)' : ''}`
  const n = (v: string) => (v.trim() === '' ? NaN : Number(v))
  const stats = (s: Sess) => ({ sets: totalSets(s.exercises.map((e) => ({ sets: n(e.sets) }))),
    minutes: sessionMinutes(s.exercises.map((e) => ({ sets: n(e.sets), rest_seconds: e.rest === '' ? null : Number(e.rest) }))) })
  const allEx = sessions.reduce((t, s) => t + s.exercises.length, 0)
  const allSets = sessions.reduce((t, s) => t + stats(s).sets, 0)
  // Short prescription bubbles under each exercise name: what the client will see at a glance.
  const bubbles = (e: Ex): { k: string; t: string }[] => {
    const out: { k: string; t: string }[] = []
    const sets = n(e.sets), lo = n(e.rep_low), hi = n(e.rep_high)
    if (Number.isFinite(sets)) out.push({ k: 'sets', t: `${sets} ${sets === 1 ? 'set' : 'sets'}` })
    if (Number.isFinite(lo) && Number.isFinite(hi)) out.push({ k: 'reps', t: `${repsText(lo, hi)} reps` })
    if (e.load.trim() && Number.isFinite(Number(e.load))) out.push({ k: 'load', t: `${Number(e.load)} ${e.load_unit}` })
    if (e.effort_kind && e.effort.trim()) out.push({ k: 'effort', t: e.effort_kind === 'rpe' ? `RPE ${e.effort}` : `${e.effort} in reserve` })
    if (e.rest !== '') out.push({ k: 'rest', t: Number(e.rest) === 0 ? 'No rest' : `Rest ${restText(Number(e.rest))}` })
    if (e.tempo.trim()) out.push({ k: 'tempo', t: `Tempo ${e.tempo.trim().toUpperCase()}` })
    return out
  }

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
    <div className="planner pgb">
      {liveVersion ? <p className="card notice small">Version {liveVersion} is live. Publishing creates version {liveVersion + 1}; workouts already logged keep the version they used.</p> : null}
      <div className="pgb-top">
        <div className="pgb-name">
          <label htmlFor="p-name">Programme name</label>
          <input id="p-name" value={name} maxLength={80} placeholder="e.g. Strength base, 3 days" onChange={(e) => setName(e.target.value)} />
        </div>
        <ul className="pgb-totals" aria-label="Programme totals">
          <li className="tn-back"><b>{sessions.length}</b> {sessions.length === 1 ? 'session' : 'sessions'}</li>
          <li className="tn-legs"><b>{allEx}</b> {allEx === 1 ? 'exercise' : 'exercises'}</li>
          <li className="tn-biceps"><b>{allSets}</b> sets a week</li>
        </ul>
      </div>
      {sessions.length > 1 ? (
        <nav className="pgb-jump" aria-label="Jump to a session">
          {sessions.map((s, i) => (
            <a key={s.uid} href={`#sess-${s.uid}`} className={`pgb-pill st-${sessionTone(i)}`}>
              <span className="pgb-dot">{i + 1}</span>{s.name || `Session ${i + 1}`}<span className="pgb-count">{s.exercises.length}</span>
            </a>
          ))}
        </nav>
      ) : null}
      {sessions.map((s, i) => {
        const st = stats(s)
        const closed = folded.has(s.uid)
        const sname = s.name || String(i + 1)
        return (
        <section className={`card plansession pgb-sess st-${sessionTone(i)}`} id={`sess-${s.uid}`} key={s.uid} aria-label={`Session ${i + 1}: ${s.name}`}>
          <header className="pgb-shead">
            <span className="pgb-num" aria-hidden="true">{i + 1}</span>
            <div className="pgb-sname">
              <label htmlFor={`s-${i}`}>Session {i + 1}</label>
              <input id={`s-${i}`} value={s.name} maxLength={40} placeholder="e.g. Upper A" onChange={(e) => setS(i, (x) => ({ ...x, name: e.target.value }))} />
            </div>
            <ul className="pgb-smeta" aria-label={`Session ${i + 1} totals`}>
              <li>{s.exercises.length} {s.exercises.length === 1 ? 'exercise' : 'exercises'}</li>
              <li>{st.sets} sets</li>
              {st.minutes ? <li title="Estimate from sets and rest">about {st.minutes} min</li> : null}
            </ul>
            <span className="orderbtns pgb-tools">
              <button type="button" className="iconbtn" disabled={i === 0} aria-label={`Move session ${sname} earlier`} title="Move earlier" onClick={() => setSessions((a) => move(a, i, -1))}>↑</button>
              <button type="button" className="iconbtn" disabled={i === sessions.length - 1} aria-label={`Move session ${sname} later`} title="Move later" onClick={() => setSessions((a) => move(a, i, 1))}>↓</button>
              <button type="button" className="iconbtn" aria-expanded={!closed} aria-controls={`sx-${s.uid}`} aria-label={closed ? `Show exercises in ${sname}` : `Hide exercises in ${sname}`} title={closed ? 'Show exercises' : 'Hide exercises'} onClick={() => fold(s.uid)}>
                <span className={`pgb-chev${closed ? '' : ' open'}`} aria-hidden="true">›</span>
              </button>
              {sessions.length > 1 ? <button type="button" className="iconbtn pgb-del" aria-label={`Remove session ${sname}`} title="Remove session" onClick={() => setSessions((a) => a.filter((_, j) => j !== i))}>✕</button> : null}
            </span>
          </header>
          {closed ? (
            <ul className="pgb-mini" aria-label={`Exercises in ${sname}`}>
              {s.exercises.map((e) => {
                const x = byId.get(e.exercise_id)
                return <li key={e.uid}><span className={`mtag sm tn-${toneOf(x?.muscle_group ?? '')}`}>{exName(e.exercise_id)}</span></li>
              })}
            </ul>
          ) : null}
          <ol className="pgb-exlist" id={`sx-${s.uid}`} hidden={closed}>
          {s.exercises.map((e, k) => {
            const id = (f: string) => `${f}-${i}-${k}`
            const x = byId.get(e.exercise_id)
            const label = exName(e.exercise_id)
            const alts = [e.alt1, e.alt2].filter(Boolean)
            return (
              <li key={e.uid} className="pgb-li"><div className="planex pgb-ex" role="group" aria-label={`Exercise ${k + 1}: ${label}`}>
                <div className="pgb-exhead">
                  <span className="pgb-exnum" aria-hidden="true">{k + 1}</span>
                  <div className="pgb-pick">
                    <label htmlFor={`e-${i}-${k}`} className="sr">Exercise {k + 1}</label>
                    <select id={`e-${i}-${k}`} value={e.exercise_id} onChange={(ev) => setE(i, k, { exercise_id: ev.target.value, alt1: e.alt1 === ev.target.value ? '' : e.alt1, alt2: e.alt2 === ev.target.value ? '' : e.alt2 })}>
                      {grouped(usable(e.exercise_id)).map(([g, items]) => (
                        <optgroup key={g} label={g}>{items.map((o) => <option key={o.id} value={o.id}>{optLabel(o)}</option>)}</optgroup>
                      ))}
                    </select>
                    <span className="pgb-tags">
                      {x ? <span className={`mtag sm tn-${toneOf(x.muscle_group)}`}>{cap(x.muscle_group)}</span> : null}
                      {x?.animated ? <span className="pgb-anim">Animated demo</span> : null}
                    </span>
                  </div>
                  <span className="orderbtns pgb-tools">
                    <button type="button" className="iconbtn" disabled={k === 0} aria-label={`Move ${label} up`} title="Move up" onClick={() => setS(i, (y) => ({ ...y, exercises: move(y.exercises, k, -1) }))}>↑</button>
                    <button type="button" className="iconbtn" disabled={k === s.exercises.length - 1} aria-label={`Move ${label} down`} title="Move down" onClick={() => setS(i, (y) => ({ ...y, exercises: move(y.exercises, k, 1) }))}>↓</button>
                    {s.exercises.length > 1 ? <button type="button" className="iconbtn pgb-del" aria-label={`Remove ${label}`} title="Remove exercise" onClick={() => setS(i, (y) => ({ ...y, exercises: y.exercises.filter((_, j) => j !== k) }))}>✕</button> : null}
                  </span>
                </div>
                <ul className="pgb-rx" aria-label={`Prescription for ${label}`}>
                  {bubbles(e).map((b) => <li key={b.k} className={`rx-${b.k}`}>{b.t}</li>)}
                </ul>
                <div className="rxgrid pgb-fields">
                  <div className="f-sets pgb-f rx-sets"><label className="small" htmlFor={id('sets')}>Sets</label>
                    <input id={id('sets')} type="number" inputMode="numeric" min={1} max={10} value={e.sets} onChange={(ev) => setE(i, k, { sets: ev.target.value })} /></div>
                  <div className="f-reps pgb-f rx-reps" role="group" aria-label={`Reps for ${label}`}><span className="small pgb-flabel" aria-hidden="true">Reps</span>
                    <span className="pgb-range">
                      <label className="sr" htmlFor={id('rep_low')}>Reps from</label>
                      <input id={id('rep_low')} type="number" inputMode="numeric" min={1} max={100} value={e.rep_low} onChange={(ev) => setE(i, k, { rep_low: ev.target.value })} />
                      <span aria-hidden="true">to</span>
                      <label className="sr" htmlFor={id('rep_high')}>Reps to</label>
                      <input id={id('rep_high')} type="number" inputMode="numeric" min={1} max={100} value={e.rep_high} onChange={(ev) => setE(i, k, { rep_high: ev.target.value })} />
                    </span></div>
                  <div className="f-load pgb-f rx-load"><label className="small" htmlFor={id('load')}>Starting load</label>
                    <span className="withunit">
                      <input id={id('load')} type="number" inputMode="decimal" min={0} step={0.5} value={e.load} placeholder="Optional" onChange={(ev) => setE(i, k, { load: ev.target.value })} />
                      <select aria-label={`Load unit for ${label}`} value={e.load_unit} onChange={(ev) => setE(i, k, { load_unit: ev.target.value as LoadUnit })}>
                        <option value="kg">kg</option><option value="lb">lb</option>
                      </select>
                    </span></div>
                  <div className="f-rest pgb-f rx-rest"><label className="small" htmlFor={id('rest')}>Rest</label>
                    <select id={id('rest')} value={e.rest} onChange={(ev) => setE(i, k, { rest: ev.target.value })}>
                      <option value="">Not set</option>
                      {[...new Set([...REST_OPTIONS.map(String), ...(e.rest ? [e.rest] : [])])].map(Number).sort((a, b) => a - b)
                        .map((r) => <option key={r} value={String(r)}>{r === 0 ? 'No rest' : restText(r)}</option>)}
                    </select></div>
                  <div className="f-effort pgb-f rx-effort"><label className="small" htmlFor={id('effort_kind')}>Effort</label>
                    <span className="withunit">
                      <select id={id('effort_kind')} value={e.effort_kind} onChange={(ev) => setE(i, k, { effort_kind: ev.target.value as Ex['effort_kind'], effort: ev.target.value ? e.effort || (ev.target.value === 'rpe' ? '8' : '2') : '' })}>
                        <option value="">No target</option><option value="rpe">RPE</option><option value="rir">Reps in reserve</option>
                      </select>
                      {e.effort_kind ? <input aria-label={e.effort_kind === 'rpe' ? `RPE for ${label}` : `Reps in reserve for ${label}`} type="number" inputMode="decimal" min={0} max={10} step={0.5}
                        value={e.effort} onChange={(ev) => setE(i, k, { effort: ev.target.value })} /> : null}
                    </span></div>
                  <div className="f-tempo pgb-f rx-tempo"><label className="small" htmlFor={id('tempo')}>Tempo</label>
                    <input id={id('tempo')} value={e.tempo} maxLength={7} placeholder="e.g. 3-1-X-0" autoCapitalize="characters" onChange={(ev) => setE(i, k, { tempo: ev.target.value })} /></div>
                </div>
                <details className="rxmore pgb-more" open={!!(e.alt1 || e.alt2 || e.note) || undefined}>
                  <summary>
                    <span>Swaps and note for the client</span>
                    {alts.map((a) => <span key={a} className="pgb-swap">{exName(a)}</span>)}
                    {e.note.trim() ? <span className="pgb-hasnote">Note added</span> : null}
                  </summary>
                  <div className="rxgrid two">
                    {(['alt1', 'alt2'] as const).map((f, m) => (
                      <div key={f}><label className="small" htmlFor={id(f)}>Alternative {m + 1}</label>
                        <select id={id(f)} value={e[f]} onChange={(ev) => setE(i, k, { [f]: ev.target.value })}>
                          <option value="">None</option>
                          {grouped(usable(e[f]).filter((o) => o.id !== e.exercise_id && o.id !== (f === 'alt1' ? e.alt2 : e.alt1))).map(([g, items]) => (
                            <optgroup key={g} label={g}>{items.map((o) => <option key={o.id} value={o.id}>{optLabel(o)}</option>)}</optgroup>
                          ))}
                        </select></div>
                    ))}
                  </div>
                  <label className="small" htmlFor={id('note')}>Note for the client</label>
                  <input id={id('note')} value={e.note} maxLength={200} placeholder="An instruction, such as 'Pause each rep on the chest.'" onChange={(ev) => setE(i, k, { note: ev.target.value })} />
                  <p className="small muted pgb-hint">Clients can swap to an alternative when they log. The note is shown with the exercise.</p>
                </details>
              </div></li>
            )
          })}
          </ol>
          {s.exercises.length < 12 && !closed ? <button type="button" className="pgb-add" onClick={() => setS(i, (y) => ({ ...y, exercises: [...y.exercises, blankEx()] }))}><span aria-hidden="true">+</span> Add exercise</button> : null}
        </section>
        )
      })}
      {sessions.length < 7 ? <button type="button" className="pgb-add pgb-addsess" onClick={() => setSessions((a) => [...a, { uid: uid(), name: `Day ${a.length + 1}`, exercises: [blankEx()] }])}><span aria-hidden="true">+</span> Add session</button> : null}
      <div className="pgb-save">
        <div className="pgb-savemsg small">
          <p role="status" aria-live="polite">{msg}</p>
          {msg ? null : <p className="muted" aria-hidden="true">{sessions.length} {sessions.length === 1 ? 'session' : 'sessions'} · {allEx} {allEx === 1 ? 'exercise' : 'exercises'} · {allSets} sets</p>}
        </div>
        <div className="row">
          <button className="btn secondary" type="button" disabled={pending} onClick={() => save(false)}>Save draft</button>
          <button className="btn" type="button" disabled={pending} onClick={() => save(true)}>Publish</button>
        </div>
      </div>
    </div>
  )
}
