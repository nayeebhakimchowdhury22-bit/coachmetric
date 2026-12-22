'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Icon } from '@/components/Icon'
import { MotionPlayer } from '@/components/MotionPlayer'
import { DemoVideo } from '@/components/DemoVideo'
import { doneText, entryUnit, restText, setsText, type DraftRow } from '@/lib/app/plan'
import { cap, toLines } from '@/lib/app/exercises'
import { plural, splitSessionName } from '@/lib/app/session-name'
import type { Session, SessionExercise } from '@/app/c/[ws]/train/WorkoutLogger'
import { Sheet } from './Sheet'

export type ActiveProps = {
  ws: string; session: Session; ready: boolean
  rows: DraftRow[]; done: number[]; swaps: Record<string, string>
  update: (i: number, field: 'kg' | 'reps', v: string) => void
  toggleDone: (i: number) => void; toggleWarmup: (i: number) => void
  swap: (slot: string, alt: string) => void; offered: (x: SessionExercise) => { id: string; name: string }[]
  startOver: () => void; submit: () => void; pending: boolean; msg: string | null
  resumedAt: string | null; unsent: boolean; finished: { id: string; exercises: number; sets: number } | null
  resting: boolean; restLeft: number; addRest: () => void; skipRest: () => void
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const HEAD = { reps: 'Reps', s: 'Seconds', min: 'Minutes' } as const

// One exercise at a time on a phone, for the moment between sets. It shows the logger's own state (WorkoutLogger):
// the same sets, draft, clock and save. Leaving with the arrow only minimises; Finish is the only way to save.
export function ActiveWorkout(p: ActiveProps) {
  const { ws, session, rows, done, swaps, ready } = p
  const list = session.exercises
  const setsOf = (slot: string) => rows.map((r, i) => ({ r, i })).filter((x) => x.r.slot === slot)
  const firstOpen = () => { const i = rows.findIndex((_, k) => !done.includes(k)); return i < 0 ? list.length - 1 : list.findIndex((x) => x.exercise_id === rows[i]!.slot) }
  const [at, setAt] = useState(0)
  const [panel, setPanel] = useState<'demo' | 'tech' | 'warm' | null>(null)
  const [effortHelp, setEffortHelp] = useState(false)
  const [sheet, setSheet] = useState<'list' | 'finish' | null>(null)
  const [again, setAgain] = useState(false)
  const [need, setNeed] = useState<number | null>(null)
  const head = useRef<HTMLHeadingElement>(null)
  const placed = useRef(false)

  // Opens at the first exercise with a set left to do, once the kept sets have been read.
  useEffect(() => {
    if (!ready || placed.current) return
    placed.current = true
    setAt(Math.max(0, firstOpen()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  const go = (n: number) => {
    setAt(n); setPanel(null); setEffortHelp(false); setNeed(null); setSheet(null)
    window.scrollTo({ top: 0 })
    requestAnimationFrame(() => head.current?.focus({ preventScroll: true }))
  }
  const closeSheet = useCallback(() => { setSheet(null); setAgain(false) }, [])
  const back = useCallback(() => document.getElementById('aw-list'), [])

  const { day: dayLabel, title } = splitSessionName(session.name)
  if (p.finished) {
    return (
      <div className="aw ph-only awdone">
        <span className="awdone-i" aria-hidden="true"><Icon name="tick" size={30} /></span>
        <h1 tabIndex={-1} ref={(el) => el?.focus({ preventScroll: true })}>{title}</h1>
        <p role="status">Workout saved. Nice work.</p>
        <p className="aw-meta">{plural(p.finished.exercises, 'exercise')} · {plural(p.finished.sets, 'set')} sent to your coach</p>
        <Link className="btn" href={`/c/${ws}`}>Back to Today</Link>
        <Link className="btn secondary" href={`/c/${ws}/train?summary=${p.finished.id}#w-${p.finished.id}`}>View summary</Link>
      </div>
    )
  }

  const x = list[Math.min(at, list.length - 1)]
  if (!x) return null
  const alt = x.alternatives.find((a) => a.id === swaps[x.exercise_id]) ?? null
  const it = alt ?? x
  const own = alt ? alt.own_cues : x.own_cues
  const cues = it.cues ? toLines(it.cues) : []
  const unit = x.load_unit, u = entryUnit(x.unit, x.rep_low), timed = u !== 'reps'
  const mine = setsOf(x.exercise_id)
  const active = mine.find((s) => !done.includes(s.i))?.i ?? -1
  const target = (v: number) => (u === 'min' ? Math.round((v / 60) * 10) / 10 : v)
  const hint = x.rep_low === x.rep_high ? `${target(x.rep_low)}` : `${target(x.rep_low)}–${target(x.rep_high)}`
  const next = list[at + 1]
  const nextName = next ? next.alternatives.find((a) => a.id === swaps[next.exercise_id])?.name ?? next.name : null
  const offered = p.offered(x)
  const hasDemo = !!(it.motion || it.demo_video || it.video)
  const filled = rows.filter((r) => r.reps.trim() !== '').length
  const complete = mine.length > 0 && active < 0
  const rxRest = [x.rest_seconds ? `${restText(x.rest_seconds)} rest` : null, x.tempo ? `tempo ${x.tempo}` : null].filter(Boolean)
  const warm = mine.filter((s) => s.r.warmup).length

  const tick = (i: number) => {
    const v = rows[i]!.reps.trim()
    if (!done.includes(i) && (v === '' || !(Number(v) > 0))) {
      setNeed(i); document.getElementById(`aw-r-${i}`)?.focus(); return
    }
    setNeed(null); (document.activeElement as HTMLElement | null)?.blur?.(); p.toggleDone(i)
  }
  const type = (i: number, f: 'kg' | 'reps', v: string) => { if (need === i) setNeed(null); p.update(i, f, v) }

  return (
    <div className="aw ph-only">
      <header className="aw-top">
        <Link className="aw-x" href={`/c/${ws}/train`} aria-label="Leave this screen. Your sets are kept."><Icon name="chevronDown" size={26} /></Link>
        <h1>{title}{dayLabel ? <span className="sr">, {dayLabel}</span> : null}</h1>
        <button type="button" id="aw-list" className="aw-x" aria-haspopup="dialog" onClick={() => setSheet('list')}><Icon name="list" size={24} /><span className="sr">Exercise list and finish</span></button>
      </header>
      <div className="aw-seg" aria-hidden="true">{list.map((e, n) => <i key={e.exercise_id} className={n === at ? 'on' : setsOf(e.exercise_id).every((s) => done.includes(s.i)) ? 'did' : ''} />)}</div>
      <div className="aw-pos"><span className="aw-n">Exercise {at + 1} of {list.length}</span><span className="tnum" aria-live="polite">{done.length} of {rows.length} sets</span></div>
      {p.resumedAt && done.length < rows.length ? <p className="sr" role="status">Your earlier sets are kept on this phone.</p> : null}
      {p.unsent && !p.pending ? <p className="aw-note" role="status">This workout was not sent yet. Open Finish to send it again.</p> : null}

      <section aria-labelledby="aw-h">
        <h2 id="aw-h" ref={head} tabIndex={-1}>{it.name}</h2>
        {alt ? <p className="aw-meta">Instead of {x.name}</p> : null}
        <p className="aw-rx">
          {timed ? setsText(x) : `${setsText({ ...x, per_side: false })} reps${x.per_side ? ' each side' : ''}`}
          {x.effort_kind && x.effort !== null ? <> · <button type="button" className="aw-rir" aria-expanded={effortHelp} onClick={() => setEffortHelp((v) => !v)}>{x.effort_kind === 'rir' ? `${x.effort} RIR` : `RPE ${x.effort}`}</button></> : null}
          {rxRest.length ? ` · ${rxRest.join(' · ')}` : null}
        </p>
        {effortHelp ? <p className="aw-help">{x.effort_kind === 'rir' ? `RIR means reps in reserve: stop when you could still do about ${x.effort} more with good form.` : `RPE is how hard a set feels out of 10. ${x.effort} means about ${Math.max(0, 10 - Number(x.effort))} more reps were possible.`}</p> : null}

        {x.note || (own && cues.length) ? (
          <div className="aw-coach"><h3>From your coach</h3>{x.note ? <p>{x.note}</p> : null}{own ? cues.map((c, i) => <p key={i}>{c}</p>) : null}</div>
        ) : null}

        <div className="aw-tools">
          {it.motion || it.demo_video ? <button type="button" className="go" aria-expanded={panel === 'demo'} onClick={() => setPanel(panel === 'demo' ? null : 'demo')}><Icon name="play" size={18} /> Watch demo</button>
            : hasDemo ? <a className="go" href={it.video!} target="_blank" rel="noopener noreferrer"><Icon name="play" size={18} /> Watch demo<span className="sr"> (opens in a new tab)</span></a> : null}
          <button type="button" aria-expanded={panel === 'tech'} onClick={() => setPanel(panel === 'tech' ? null : 'tech')}>Technique <Icon name="chevronDown" size={18} /></button>
          <button type="button" className="quiet" aria-expanded={panel === 'warm'} onClick={() => setPanel(panel === 'warm' ? null : 'warm')}>Warm-up{warm ? ` (${warm})` : ''}</button>
        </div>
        {panel === 'demo' ? (
          <div className="aw-panel">{it.motion ? <MotionPlayer key={it.motion} ws={ws} asset={it.motion} name={it.name} compact autoStart /> : it.demo_video ? <DemoVideo key={it.demo_video.id} video={it.demo_video.id} channel={it.demo_video.channel} name={it.name} compact autoStart /> : null}</div>
        ) : null}
        {panel === 'tech' ? (
          <div className="aw-panel">
            {it.muscle || it.equipment ? <p className="aw-meta">{[it.muscle, it.equipment].filter(Boolean).map((v) => cap(v!)).join(' · ')}</p> : null}
            {!own && cues.length ? <ul>{cues.map((c, i) => <li key={i}>{c}</li>)}</ul> : null}
            {offered.length ? (
              <div className="aw-swap"><label htmlFor={`swap-${x.exercise_id}`}>Exercise to do</label>
                <select id={`swap-${x.exercise_id}`} value={swaps[x.exercise_id] ?? ''} onChange={(e) => p.swap(x.exercise_id, e.target.value)}>
                  <option value="">{x.name} (planned)</option>
                  {offered.map((a) => <option key={a.id} value={a.id}>{a.name} (coach&apos;s alternative)</option>)}
                </select></div>
            ) : null}
            {it.video && (it.motion || it.demo_video) ? <a className="aw-link" href={it.video} target="_blank" rel="noopener noreferrer">Watch how it&apos;s done</a> : null}
            <Link className="aw-link" href={`/c/${ws}/train/library/${it.id ?? x.exercise_id}`}>How to do it, muscles worked and similar exercises</Link>
          </div>
        ) : null}
        {panel === 'warm' ? (
          <div className="aw-panel"><p className="aw-meta">Tap the sets you used to warm up.</p>
            <div className="aw-warm" role="group" aria-label="Warm-up sets">{mine.map(({ r, i }) => <button key={i} type="button" aria-pressed={!!r.warmup} aria-label={`${it.name} set ${r.set_number} is a warm-up`} onClick={() => p.toggleWarmup(i)}>Set {r.set_number}</button>)}</div>
          </div>
        ) : null}

        <p className="aw-last">{it.last ? <>Last time, {day(it.last.date)}: <span className="tnum">{it.last.sets.map((s) => doneText(s, unit)).join(', ')}</span></> : 'No earlier result'}</p>

        <div className={`aw-grid${timed ? ' timed' : ''}`} aria-busy={!ready}>
          <div className="aw-row aw-hd" aria-hidden="true"><span>Set</span>{timed ? null : <span>{unit}</span>}<span>{HEAD[u]}</span><span>Done</span></div>
          {mine.map(({ r, i }) => {
            const did = done.includes(i)
            return (
              <div key={i} className={`aw-row${did ? ' did' : ''}${i === active ? ' on' : ''}`} role="group" aria-label={`Set ${r.set_number}${r.warmup ? ', warm-up' : ''}${did ? ', done' : i === active ? ', current' : ''}`}>
                <span className="aw-s">{r.set_number}{r.warmup ? <small>Warm-up</small> : null}</span>
                {timed ? null : <input disabled={!ready} aria-label={`${it.name} set ${r.set_number} ${unit}`} inputMode="decimal" type="number" min={0} max={unit === 'lb' ? 2204 : 1000} step="any" placeholder="–" value={ready ? r.kg : ''} onChange={(e) => type(i, 'kg', e.target.value)} onFocus={(e) => e.target.select()} />}
                <input disabled={!ready} id={`aw-r-${i}`} aria-label={`${it.name} set ${r.set_number} ${HEAD[u].toLowerCase()}`} aria-invalid={need === i || undefined} aria-describedby={need === i ? 'aw-need' : undefined} inputMode={u === 'min' ? 'decimal' : 'numeric'} type="number" min={0} max={timed ? 7200 : 200} step={u === 'min' ? 'any' : 1}
                  placeholder={hint} value={ready ? r.reps : ''} onChange={(e) => type(i, 'reps', e.target.value)} onFocus={(e) => e.target.select()} />
                <button type="button" className="aw-tick" disabled={!ready} aria-pressed={did} aria-label={`${it.name} set ${r.set_number} logged`} onClick={() => tick(i)}><i><Icon name="tick" size={20} /></i></button>
                {need === i ? <p id="aw-need" className="aw-need" role="alert">Enter the {HEAD[u].toLowerCase()} you did, then tick the set.</p> : null}
              </div>
            )
          })}
        </div>
      </section>

      {p.resting ? (
        <div className="aw-rest" role="group" aria-label="Rest timer">
          <Icon name="stopwatch" size={26} /><span>Rest</span><strong role="timer" aria-live="off">{clock(p.restLeft)}</strong>
          <button type="button" onClick={p.addRest}>+15 s</button><button type="button" onClick={p.skipRest}>Skip<span className="sr"> rest</span></button>
        </div>
      ) : null}

      {next ? (
        <button type="button" className={`aw-next${complete ? ' ready' : ''}`} onClick={() => go(at + 1)}><span><small>Up next</small><strong>{nextName}</strong></span><Icon name="chevron" size={22} /></button>
      ) : null}
      {!next || done.length === rows.length ? <button type="button" className="btn aw-fin" disabled={!ready} onClick={() => setSheet('finish')}>Finish workout</button> : null}

      <Sheet open={sheet === 'list'} onClose={closeSheet} returnTo={back} title={title} sub={`${done.length} of ${rows.length} sets logged`} className="tall"
        foot={<button type="button" className="btn csheet-save" onClick={() => setSheet('finish')}>Finish workout</button>}>
        <ol className="aw-ex">
          {list.map((e, n) => {
            const s = setsOf(e.exercise_id), d = s.filter((k) => done.includes(k.i)).length
            return (
              <li key={e.exercise_id}><button type="button" aria-current={n === at ? 'step' : undefined} onClick={() => go(n)}>
                <span className="aw-ex-n" aria-hidden="true">{d === s.length ? <Icon name="tick" size={18} /> : n + 1}</span>
                <span>{e.alternatives.find((a) => a.id === swaps[e.exercise_id])?.name ?? e.name}</span><small className="tnum">{d} of {s.length}<span className="sr"> sets logged</span></small>
              </button></li>
            )
          })}
        </ol>
        {p.resumedAt || done.length || p.unsent ? (
          again ? <div className="aw-again" role="alert"><p>This clears every set you entered in this session.</p><div><button type="button" className="btn secondary" onClick={() => setAgain(false)}>Keep my sets</button><button type="button" className="btn secondary bad" onClick={() => { p.startOver(); go(0) }}>Clear and restart</button></div></div>
            : <button type="button" className="aw-link" onClick={() => setAgain(true)}>Start over</button>
        ) : null}
      </Sheet>
      <Sheet open={sheet === 'finish'} onClose={closeSheet} returnTo={back} title="Finish workout" sub={title}
        foot={<><p role="status" aria-live="polite" className="csheet-msg">{p.msg}</p><button type="button" className="btn csheet-save" data-autofocus="" disabled={p.pending} aria-busy={p.pending} onClick={p.submit}>{p.pending ? 'Saving…' : 'Save workout'}</button><button type="button" className="btn secondary csheet-save" disabled={p.pending} onClick={closeSheet}>Keep training</button></>}>
        <p className="aw-sum">{filled ? <><strong>{plural(filled, 'set')}</strong> will be saved and sent to your coach.</> : 'You haven’t entered any sets yet.'}</p>
        {filled && filled < rows.length ? <p className="aw-meta">{plural(rows.length - filled, 'empty set')} left out.</p> : null}
        {filled > done.filter((i) => rows[i]?.reps.trim()).length ? <p className="aw-meta">This includes sets you filled in but didn&apos;t tick.</p> : null}
      </Sheet>
    </div>
  )
}

export type SessionRow = { id: string; name: string; exercises: number; sets: number }
// The sessions of the programme on the Train tab: what is next, and any session with sets kept on this phone.
export function SessionList({ ws, sessions, suggested, state }: { ws: string; sessions: SessionRow[]; suggested: string; state: Record<string, 'unsent' | 'open'> }) {
  return (
    <section className="aw-sess ph-only" aria-labelledby="aw-sess-h">
      <h2 id="aw-sess-h">Sessions</h2>
      <ul role="list">
        {sessions.map((s) => {
          const { day: d, title } = splitSessionName(s.name), st = state[s.id]
          const tag = st === 'unsent' ? 'Not sent yet' : st === 'open' ? 'In progress' : s.id === suggested ? 'Next up' : null
          return (
            <li key={s.id}><Link href={`/c/${ws}/train?session=${s.id}`}>
              <span><strong>{title}</strong><small>{[d, `${plural(s.exercises, 'exercise')}, ${plural(s.sets, 'set')}`].filter(Boolean).join(' · ')}</small></span>
              {tag ? <em>{tag}</em> : null}<Icon name="chevron" size={18} />
            </Link></li>
          )
        })}
      </ul>
    </section>
  )
}
