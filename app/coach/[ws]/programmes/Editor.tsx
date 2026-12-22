'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveProgramme } from '@/app/actions/coaching'
import { fromStoredKg, toStoredKg, move, restText, REST_OPTIONS, repsText, type LoadUnit, type EffortKind, type Prescription } from '@/lib/app/plan'
import { sessionTone, sessionMinutes, totalSets } from '@/lib/app/programmes'
import { toneOf, cap } from '@/lib/app/exercises'
import { amountText, weeksByRx, weeksText, weekTotals, usualRx, PHASES, PHASE_LABEL, MODES, MODE_LABEL, MAX_SECONDS, type Mode, type Phase, type Plan, type PlanWeek, type RxRow, type Unit } from '@/lib/app/weekly'

type Ex = {
  uid: number; exercise_id: string; sets: string; rep_low: string; rep_high: string; load: string; load_unit: LoadUnit
  effort_kind: '' | EffortKind; effort: string; rest: string; tempo: string; alt1: string; alt2: string; note: string
  unit: Unit; per_side: boolean; mode: Mode; rx: Rx[]
}
// One weekly prescription while it is being typed.
type Rx = { sets: string; low: string; high: string; rest: string; effort: string }
type Cell = { sess: number; rx: number } | null
type Week = { uid: number; phase: Phase; cells: Cell[] }
type Sess = { uid: number; name: string; exercises: Ex[] }
export type EditorExercise = Prescription & { exercise_id: string; alternatives: string[]; note: string | null; mode?: Mode; rx?: RxRow[] | null }
export type EditorInput = { programmeId: string | null; name: string; sessions: { name: string; exercises: EditorExercise[] }[]; plan?: Plan }
type LibraryItem = { id: string; name: string; muscle_group: string; archived_at?: string | null; animated?: boolean }

export function Editor({ ws, initial, library, liveVersion, defaultUnit = 'kg' }: { ws: string; initial: EditorInput; library: LibraryItem[]; liveVersion: number | null; defaultUnit?: LoadUnit }) {
  const router = useRouter()
  const nextId = useRef(0)
  const uid = () => ++nextId.current
  const blankEx = (count = 0): Ex => ({ uid: uid(), exercise_id: library.find((x) => !x.archived_at)?.id ?? '', sets: '3', rep_low: '8', rep_high: '12', load: '', load_unit: defaultUnit,
    effort_kind: '', effort: '', rest: '', tempo: '', alt1: '', alt2: '', note: '',
    unit: 'reps', per_side: false, mode: 'strength', rx: Array.from({ length: count }, () => ({ sets: '3', low: '8', high: '12', rest: '', effort: '' })) })
  const fromInput = (e: EditorExercise): Ex => ({
    uid: uid(), exercise_id: e.exercise_id, sets: String(e.sets), rep_low: String(e.rep_low), rep_high: String(e.rep_high),
    load: e.start_kg === null ? '' : String(fromStoredKg(e.start_kg, e.load_unit)), load_unit: e.load_unit,
    effort_kind: e.effort_kind ?? '', effort: e.effort === null ? '' : String(Number(e.effort)), rest: e.rest_seconds === null ? '' : String(e.rest_seconds),
    tempo: e.tempo ?? '', alt1: e.alternatives[0] ?? '', alt2: e.alternatives[1] ?? '', note: e.note ?? '',
    unit: e.unit ?? 'reps', per_side: !!e.per_side, mode: e.mode ?? 'strength',
    rx: (e.rx ?? []).map((r) => ({ sets: String(r.sets), low: String(r.low), high: String(r.high), rest: r.rest === null ? '' : String(r.rest), effort: r.effort === null ? '' : String(Number(r.effort)) })),
  })
  const [name, setName] = useState(initial.name)
  const [sessions, setSessions] = useState<Sess[]>(() => initial.sessions.length
    ? initial.sessions.map((s) => ({ uid: uid(), name: s.name, exercises: s.exercises.map(fromInput) }))
    : [{ uid: uid(), name: 'Day 1', exercises: [blankEx()] }])
  const [weeks, setWeeks] = useState<Week[] | null>(() => initial.plan?.weeks?.map((w) => ({
    uid: uid(), phase: w.phase, cells: Array.from({ length: 7 }, (_, d) => { const x = w.days.find((y) => y.day === d + 1); return x ? { sess: sessions[x.session - 1]!.uid, rx: x.rx } : null }),
  })) ?? null)
  const [progression, setProgression] = useState(initial.plan?.progression ?? '')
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
  // Totals from the usual numbers: with a schedule, the ones used in most weeks.
  const stats = (s: Sess) => {
    const now = s.exercises.map((e) => { const r = e.rx[usualRx(planWeeks, at.get(s.uid) ?? 1, e.rx.length) - 1]; return { sets: n(r ? r.sets : e.sets), rest: r ? r.rest : e.rest, unit: e.unit, per_side: e.per_side, rep_high: n(r ? r.high : e.rep_high) || 0 } })
    return { sets: totalSets(now), minutes: sessionMinutes(now.map((e) => ({ ...e, rest_seconds: e.rest === '' ? null : Number(e.rest) }))) }
  }
  // ---- week by week ----
  // The schedule in the shape the shared helpers read, by session position.
  const at = new Map(sessions.map((s, i) => [s.uid, i + 1]))
  const planWeeks: PlanWeek[] = (weeks ?? []).map((w) => ({ phase: w.phase, days: w.cells.flatMap((c, d) => (c && at.has(c.sess) ? [{ day: d + 1, session: at.get(c.sess)!, rx: c.rx }] : [])) }))
  const rxOut = (r: Rx): RxRow => ({ sets: n(r.sets), low: n(r.low), high: n(r.high), rest: r.rest === '' ? null : Number(r.rest), effort: r.effort.trim() === '' ? null : Number(r.effort) })
  const countOf = (s: Sess) => s.exercises[0]?.rx.length ?? 0
  const setR = (i: number, k: number, r: number, patch: Partial<Rx>) => setS(i, (s) => ({ ...s, exercises: s.exercises.map((e, j) => (j === k ? { ...e, rx: e.rx.map((x, m) => (m === r ? { ...x, ...patch } : x)) } : e)) }))
  const setCell = (w: number, d: number, v: string) => setWeeks((all) => all!.map((x, i) => (i !== w ? x : { ...x, cells: x.cells.map((c, j) => (j !== d ? c : v ? { sess: Number(v.split(':')[0]), rx: Number(v.split(':')[1]) } : null)) })))
  const planByWeek = () => {
    const days = [0, 2, 4, 1, 3, 5, 6]
    setSessions((all) => all.map((s) => ({ ...s, exercises: s.exercises.map((e) => ({ ...e, rx: [{ sets: e.sets, low: e.rep_low, high: e.rep_high, rest: e.rest, effort: e.effort }] })) })))
    setWeeks((['learn', 'build', 'build', 'review'] as Phase[]).map((phase) => ({ uid: uid(), phase, cells: Array.from({ length: 7 }, (_, d) => { const k = days.indexOf(d); return sessions[k] ? { sess: sessions[k]!.uid, rx: 1 } : null }) })))
  }
  // Back to one prescription per exercise: the one used in most weeks.
  const sameEveryWeek = () => {
    setSessions((all) => all.map((s, i) => { const u = usualRx(planWeeks, i + 1, countOf(s)) - 1
      return { ...s, exercises: s.exercises.map((e) => { const r = e.rx[u]; return r ? { ...e, sets: r.sets, rep_low: r.low, rep_high: r.high, rest: r.rest, effort: r.effort, rx: [] } : { ...e, rx: [] } }) } }))
    setWeeks(null)
  }
  const addRx = (i: number) => setS(i, (s) => ({ ...s, exercises: s.exercises.map((e) => ({ ...e, rx: [...e.rx, { ...e.rx[e.rx.length - 1]! }] })) }))
  const dropRx = (i: number, r: number) => {
    const u = sessions[i]!.uid
    setS(i, (s) => ({ ...s, exercises: s.exercises.map((e) => ({ ...e, rx: e.rx.filter((_, m) => m !== r) })) }))
    setWeeks((all) => all!.map((w) => ({ ...w, cells: w.cells.map((c) => (c && c.sess === u && c.rx > r + 1 ? { ...c, rx: c.rx - 1 } : c)) })))
  }
  const allEx = sessions.reduce((t, s) => t + s.exercises.length, 0)
  const weekSets = planWeeks.map((w) => weekTotals(w, sessions.map((s) => ({ exercises: s.exercises.map((e) => ({ mode: e.mode, rx: e.rx.map(rxOut) })) }))).sets).map((x) => (Number.isFinite(x) ? x : 0))
  const allSets = weeks ? (Math.min(...weekSets) === Math.max(...weekSets) ? `${weekSets[0] ?? 0}` : `${Math.min(...weekSets)}–${Math.max(...weekSets)}`) : sessions.reduce((t, s) => t + stats(s).sets, 0)
  // Short prescription bubbles under each exercise name: what the client will see at a glance.
  const bubbles = (e: Ex): { k: string; t: string }[] => {
    const out: { k: string; t: string }[] = []
    const sets = n(e.sets), lo = n(e.rep_low), hi = n(e.rep_high)
    if (weeks) return out
    if (Number.isFinite(sets)) out.push({ k: 'sets', t: `${sets} ${sets === 1 ? 'set' : 'sets'}` })
    if (Number.isFinite(lo) && Number.isFinite(hi)) out.push({ k: 'reps', t: e.unit === 'seconds' ? amountText(lo, hi, 'seconds', e.per_side) : `${repsText(lo, hi)} reps${e.per_side ? ' each side' : ''}` })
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
          unit: e.unit, per_side: e.per_side, mode: e.mode, rx: weeks ? e.rx.map((r) => ({ ...rxOut(r), effort: e.effort_kind ? num(r.effort) : null })) : null,
          tempo: e.tempo.trim() || null, alternatives: [e.alt1, e.alt2].filter(Boolean), note: e.note.trim() || null,
        }
      }),
    }))
    // With a schedule the usual numbers come from the weekly ones, so keep them valid here.
    if (weeks) for (const s of payload) for (const e of s.exercises) { const r = e.rx![0]!; e.sets = r.sets; e.rep_low = r.low; e.rep_high = r.high; e.rest_seconds = r.rest; e.effort = r.effort }
    if (weeks && payload.some((s) => s.exercises.some((e) => e.effort_kind && e.rx!.some((r) => r.effort === null)))) return setMsg('Give every week an effort number, or choose no effort target.')
    const empty = planWeeks.findIndex((w) => !w.days.length)
    if (empty >= 0) return setMsg(`Week ${empty + 1} has no sessions. Give it one, or remove the week.`)
    const plan = weeks || initial.plan?.template_key || progression.trim() ? { weeks: weeks ? planWeeks : null, progression: progression.trim() || null, template_key: initial.plan?.template_key ?? null, template_version: initial.plan?.template_version ?? null } : null
    if (payload.some((s) => s.exercises.some((e) => e.start_kg !== null && !Number.isFinite(e.start_kg)))) return setMsg('Check the loads: numbers only.')
    start(async () => {
      try {
        const r = await saveProgramme(ws, initial.programmeId, name, payload, publish, plan)
        if (!r.ok) return setMsg(r.error)
        setMsg(publish ? 'Published. Clients on an older version keep it until you assign this one.' : 'Draft saved.')
        if (!initial.programmeId) router.replace(`/coach/${ws}/programmes/${r.programmeId}`)
        else router.refresh()
      } catch { setMsg("We couldn't save. Check your connection and try again. Your changes are still here.") }
    })
  }

  const restChoices = (cur: string) => [...new Set([...REST_OPTIONS.map(String), ...(cur ? [cur] : [])])].map(Number).sort((a, b) => a - b)
    .map((r) => <option key={r} value={String(r)}>{r === 0 ? 'No rest' : restText(r)}</option>)

  // Below the sessions until the programme is planned by week, then above them.
  const weekCard = (
    <section className="card pgb-weeks" aria-labelledby="wk-h">
      <header><h2 id="wk-h">Weekly schedule</h2>
        {weeks ? <button type="button" className="link small" onClick={sameEveryWeek}>Use the same week every time</button> : <button type="button" className="btn small secondary" onClick={() => { planByWeek(); requestAnimationFrame(() => document.getElementById('wk-h')?.scrollIntoView({ block: 'center' })) }}>Plan week by week</button>}
      </header>
      {weeks ? (
        <>
          <p className="small muted">Pick the session for each day. A session with more than one set of numbers lists each as P1, P2 and so on; edit them under the session.</p>
          <div className="pgb-wkscroll" role="group" aria-label="Schedule by week" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Week</th><th scope="col">Phase</th>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <th key={d} scope="col">{d}</th>)}<th scope="col">Sets</th><th scope="col"><span className="sr">Remove</span></th></tr></thead>
              <tbody>
                {weeks.map((w, i) => (
                  <tr key={w.uid}>
                    <th scope="row">{i + 1}</th>
                    <td><select aria-label={`Phase of week ${i + 1}`} value={w.phase} onChange={(e) => setWeeks(weeks.map((x, j) => (j === i ? { ...x, phase: e.target.value as Phase } : x)))}>{PHASES.map((p) => <option key={p} value={p}>{PHASE_LABEL[p]}</option>)}</select></td>
                    {w.cells.map((c, d) => (
                      <td key={d}><select className={c ? undefined : 'rest'} aria-label={`Week ${i + 1} ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][d]}`} value={c ? `${c.sess}:${c.rx}` : ''} onChange={(e) => setCell(i, d, e.target.value)}>
                        <option value="">Rest</option>
                        {sessions.flatMap((s, k) => Array.from({ length: countOf(s) }, (_, r) => <option key={`${s.uid}:${r + 1}`} value={`${s.uid}:${r + 1}`}>{`${k + 1}${countOf(s) > 1 ? ` P${r + 1}` : ''} · ${s.name || `Session ${k + 1}`}`}</option>))}
                      </select></td>
                    ))}
                    <td className="tnum">{weekSets[i]}</td>
                    <td>{weeks.length > 1 ? <button type="button" className="iconbtn pgb-del" aria-label={`Remove week ${i + 1}`} title="Remove week" onClick={() => setWeeks(weeks.filter((_, j) => j !== i))}>✕</button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {weeks.length < 52 ? <button type="button" className="link small" onClick={() => setWeeks([...weeks, { ...weeks[weeks.length - 1]!, uid: uid(), cells: [...weeks[weeks.length - 1]!.cells] }])}>Add a week</button> : null}
          <label htmlFor="wk-prog">Progression rule for the client</label>
          <textarea id="wk-prog" rows={3} maxLength={1000} value={progression} placeholder="When to add reps or weight" onChange={(e) => setProgression(e.target.value)} />
        </>
      ) : <p className="small muted">The same sessions repeat each week. Plan week by week to set phases, change sets and reps over time, and put every session on the client&apos;s calendar.</p>}
    </section>
  )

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
      {weeks ? weekCard : null}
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
              {sessions.length > 1 ? <button type="button" className="iconbtn pgb-del" aria-label={`Remove session ${sname}`} title="Remove session" onClick={() => { setWeeks((all) => all?.map((w) => ({ ...w, cells: w.cells.map((c) => (c?.sess === s.uid ? null : c)) })) ?? null); setSessions((a) => a.filter((_, j) => j !== i)) }}>✕</button> : null}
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
          {weeks && !closed ? (
            <ul className="pgb-rxset" aria-label={`Numbers used in ${sname}`}>
              {weeksByRx(planWeeks, i + 1, countOf(s)).map((w, r) => (
                <li key={r}><b>P{r + 1}</b> {weeksText(w)}{countOf(s) > 1 && !w.length ? <button type="button" className="link small" onClick={() => dropRx(i, r)} aria-label={`Remove P${r + 1} from ${sname}`}>Remove</button> : null}</li>
              ))}
              {countOf(s) < 12 ? <li><button type="button" className="link small" onClick={() => addRx(i)} aria-label={`Add different numbers to ${sname}`}>Add different numbers</button></li> : null}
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
                {weeks ? (
                  <table className="pgb-rxt">
                    <thead><tr><th scope="col">Weeks</th><th scope="col">Sets</th><th scope="col">{e.unit === 'seconds' ? 'Seconds' : 'Reps'}</th><th scope="col">Rest</th>{e.effort_kind ? <th scope="col">{e.effort_kind === 'rpe' ? 'RPE' : 'In reserve'}</th> : null}</tr></thead>
                    <tbody>{e.rx.map((r, m) => {
                      const f = (x: string) => `${x} for ${label}, P${m + 1}`
                      return (
                        <tr key={m}>
                          <th scope="row"><b>P{m + 1}</b> <span>{weeksText(weeksByRx(planWeeks, i + 1, e.rx.length)[m] ?? [])}</span></th>
                          <td><input aria-label={f('Sets')} type="number" inputMode="numeric" min={1} max={10} value={r.sets} onChange={(ev) => setR(i, k, m, { sets: ev.target.value })} /></td>
                          <td><span className="pgb-range">
                            <input aria-label={f(e.unit === 'seconds' ? 'Seconds from' : 'Reps from')} type="number" inputMode="numeric" min={1} max={e.unit === 'seconds' ? MAX_SECONDS : 100} value={r.low} onChange={(ev) => setR(i, k, m, { low: ev.target.value })} /><span aria-hidden="true">to</span>
                            <input aria-label={f(e.unit === 'seconds' ? 'Seconds to' : 'Reps to')} type="number" inputMode="numeric" min={1} max={e.unit === 'seconds' ? MAX_SECONDS : 100} value={r.high} onChange={(ev) => setR(i, k, m, { high: ev.target.value })} />
                          </span></td>
                          <td><select aria-label={f('Rest')} value={r.rest} onChange={(ev) => setR(i, k, m, { rest: ev.target.value })}><option value="">Not set</option>{restChoices(r.rest)}</select></td>
                          {e.effort_kind ? <td><input aria-label={f('Effort')} type="number" inputMode="decimal" min={0} max={10} step={0.5} value={r.effort} onChange={(ev) => setR(i, k, m, { effort: ev.target.value })} /></td> : null}
                        </tr>
                      )
                    })}</tbody>
                  </table>
                ) : null}
                <div className="rxgrid pgb-fields">
                  {weeks ? null : <><div className="f-sets pgb-f rx-sets"><label className="small" htmlFor={id('sets')}>Sets</label>
                    <input id={id('sets')} type="number" inputMode="numeric" min={1} max={10} value={e.sets} onChange={(ev) => setE(i, k, { sets: ev.target.value })} /></div>
                  <div className="f-reps pgb-f rx-reps" role="group" aria-label={`${e.unit === 'seconds' ? 'Seconds' : 'Reps'} for ${label}`}><span className="small pgb-flabel" aria-hidden="true">{e.unit === 'seconds' ? 'Seconds' : 'Reps'}</span>
                    <span className="pgb-range">
                      <label className="sr" htmlFor={id('rep_low')}>{e.unit === 'seconds' ? 'Seconds' : 'Reps'} from</label>
                      <input id={id('rep_low')} type="number" inputMode="numeric" min={1} max={e.unit === 'seconds' ? MAX_SECONDS : 100} value={e.rep_low} onChange={(ev) => setE(i, k, { rep_low: ev.target.value })} />
                      <span aria-hidden="true">to</span>
                      <label className="sr" htmlFor={id('rep_high')}>{e.unit === 'seconds' ? 'Seconds' : 'Reps'} to</label>
                      <input id={id('rep_high')} type="number" inputMode="numeric" min={1} max={e.unit === 'seconds' ? MAX_SECONDS : 100} value={e.rep_high} onChange={(ev) => setE(i, k, { rep_high: ev.target.value })} />
                    </span></div></>}
                  <div className="f-load pgb-f rx-load"><label className="small" htmlFor={id('load')}>Starting load</label>
                    <span className="withunit">
                      <input id={id('load')} type="number" inputMode="decimal" min={0} step={0.5} value={e.load} placeholder="Optional" onChange={(ev) => setE(i, k, { load: ev.target.value })} />
                      <select aria-label={`Load unit for ${label}`} value={e.load_unit} onChange={(ev) => setE(i, k, { load_unit: ev.target.value as LoadUnit })}>
                        <option value="kg">kg</option><option value="lb">lb</option>
                      </select>
                    </span></div>
                  {weeks ? null : <div className="f-rest pgb-f rx-rest"><label className="small" htmlFor={id('rest')}>Rest</label>
                    <select id={id('rest')} value={e.rest} onChange={(ev) => setE(i, k, { rest: ev.target.value })}>
                      <option value="">Not set</option>
                      {restChoices(e.rest)}
                    </select></div>}
                  <div className="f-effort pgb-f rx-effort"><label className="small" htmlFor={id('effort_kind')}>Effort</label>
                    <span className="withunit">
                      <select id={id('effort_kind')} value={e.effort_kind} onChange={(ev) => setE(i, k, { effort_kind: ev.target.value as Ex['effort_kind'], effort: ev.target.value ? e.effort || (ev.target.value === 'rpe' ? '8' : '2') : '',
                        rx: e.rx.map((r) => ({ ...r, effort: ev.target.value ? r.effort || (ev.target.value === 'rpe' ? '8' : '2') : '' })) })}>
                        <option value="">No target</option><option value="rpe">RPE</option><option value="rir">Reps in reserve</option>
                      </select>
                      {e.effort_kind && !weeks ? <input aria-label={e.effort_kind === 'rpe' ? `RPE for ${label}` : `Reps in reserve for ${label}`} type="number" inputMode="decimal" min={0} max={10} step={0.5}
                        value={e.effort} onChange={(ev) => setE(i, k, { effort: ev.target.value })} /> : null}
                    </span></div>
                  <div className="f-tempo pgb-f rx-tempo"><label className="small" htmlFor={id('tempo')}>Tempo</label>
                    <input id={id('tempo')} value={e.tempo} maxLength={7} placeholder="e.g. 3-1-X-0" autoCapitalize="characters" onChange={(ev) => setE(i, k, { tempo: ev.target.value })} /></div>
                </div>
                <details className="rxmore pgb-more" open={!!(e.alt1 || e.alt2 || e.note) || undefined}>
                  <summary>
                    <span>Swaps, timing and note for the client</span>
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
                  <div className="rxgrid two">
                    <div><label className="small" htmlFor={id('unit')}>Measured in</label>
                      <select id={id('unit')} value={e.unit} onChange={(ev) => setE(i, k, { unit: ev.target.value as Unit })}><option value="reps">Reps</option><option value="seconds">Seconds</option></select></div>
                    <div><label className="small" htmlFor={id('mode')}>Kind of work</label>
                      <select id={id('mode')} value={e.mode} onChange={(ev) => setE(i, k, { mode: ev.target.value as Mode })}>{MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}</select></div>
                  </div>
                  <label className="inline small pgb-side"><input type="checkbox" checked={e.per_side} onChange={(ev) => setE(i, k, { per_side: ev.target.checked })} /> Each side in turn</label>
                  <label className="small" htmlFor={id('note')}>Note for the client</label>
                  <input id={id('note')} value={e.note} maxLength={200} placeholder="An instruction, such as 'Pause each rep on the chest.'" onChange={(ev) => setE(i, k, { note: ev.target.value })} />
                  <p className="small muted pgb-hint">Clients can swap to an alternative when they log. The note is shown with the exercise.</p>
                </details>
              </div></li>
            )
          })}
          </ol>
          {s.exercises.length < 12 && !closed ? <button type="button" className="pgb-add" onClick={() => setS(i, (y) => ({ ...y, exercises: [...y.exercises, blankEx(countOf(y))] }))}><span aria-hidden="true">+</span> Add exercise</button> : null}
        </section>
        )
      })}
      {sessions.length < 7 ? <button type="button" className="pgb-add pgb-addsess" onClick={() => setSessions((a) => [...a, { uid: uid(), name: `Day ${a.length + 1}`, exercises: [blankEx(weeks ? 1 : 0)] }])}><span aria-hidden="true">+</span> Add session</button> : null}
      {weeks ? null : weekCard}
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
