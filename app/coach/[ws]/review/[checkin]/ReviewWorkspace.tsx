'use client'
import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { flushSync } from 'react-dom'
import { Icon, type IconName } from '@/components/Icon'
import { useRouter } from 'next/navigation'
import { saveReviewDraft, saveReviewNote, sendReview, type DraftInput } from '@/app/actions/coaching'
import { VideoRecorder, type ReplyVideo } from '@/components/video/VideoRecorder'

const GROUPS: Record<string, string> = { encourage: 'Encourage', adjust: 'Adjust', support: 'Support' }
type Template = { id: string; grp: string; body: string }
type ActionT = { id: string; body: string }
type Draft = { revision: number; template_ids: string[]; actions: { template_id: string; due_on: string }[]; steps_target: number | null; updated_at: string; note?: string | null } | null

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10)
}
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

const shortDay = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

// One optional part of the reply: a quiet row with its count, opened when it is wanted. Hidden, not removed, when
// closed, so a recording or a half-typed search is still there on reopening.
function Extra({ icon, label, count, open, onToggle, children }: { icon: IconName; label: string; count: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const id = useId()
  return (
    <section className={`extra${open ? ' open' : ''}`}>
      <h3><button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <Icon name={icon} size={16} /><span>{label}</span><em>{count}</em><Icon name="chevronDown" size={15} />
      </button></h3>
      <div id={id} className="extrabody" hidden={!open}>{children}</div>
    </section>
  )
}

export function ReviewWorkspace({ ws, checkinId, clientName, templates, actionTemplates, draft, today, currentSteps, next, doneHref, nextLabel = 'check-in', video: initialVideo = null, page = false, cues = [] }: {
  ws: string; checkinId: string; clientName: string; templates: Template[]; actionTemplates: ActionT[]; draft: Draft; today: string; currentSteps: number | null
  // The next check-in still waiting for a reply, if any, so the coach can carry on straight away.
  next: { href: string; name: string } | null
  doneHref?: string // where to go after sending when there is no next one (default: the check-ins list)
  nextLabel?: 'check-in' | 'client'
  // A video already recorded for this reply (not sent yet).
  video?: ReplyVideo | null
  // On the review page, narrow screens keep the reply behind a "Write reply" button that opens it full screen.
  page?: boolean
  cues?: string[] // what changed, repeated above the editor there, for the coach only
}) {
  const router = useRouter()
  const [picked, setPicked] = useState<string[]>(draft?.template_ids ?? [])
  const [actions, setActions] = useState(draft?.actions ?? [])
  const [steps, setSteps] = useState<string>(draft?.steps_target ? String(draft.steps_target) : '')
  const [revision, setRevision] = useState<number | null>(draft?.revision ?? null)
  const [savedAt, setSavedAt] = useState<string | null>(draft?.updated_at ?? null)
  const [dirty, setDirty] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pending, start] = useTransition()
  const [goNext, setGoNext] = useState(true)
  const [find, setFind] = useState('')
  const [note, setNote] = useState<string>(draft?.note ?? '')
  const [noteDirty, setNoteDirty] = useState(false)
  const [video, setVideo] = useState<ReplyVideo | null>(initialVideo)
  const [videoBusy, setVideoBusy] = useState<string | null>(null)
  const [openPart, setOpenPart] = useState<string | null>(initialVideo ? 'video' : null)
  const flip = (k: string) => setOpenPart((x) => (x === k ? null : k))
  const [findAct, setFindAct] = useState('')
  const [writing, setWriting] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const noteEl = useRef<HTMLTextAreaElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const readAt = useRef(0)
  const sendKey = useRef<string>('')
  const revRef = useRef(revision)
  revRef.current = revision
  useEffect(() => { sendKey.current = crypto.randomUUID() }, [])

  // A newer draft from the server (after a conflict reload) replaces what's on screen.
  useEffect(() => {
    setPicked(draft?.template_ids ?? []); setActions(draft?.actions ?? [])
    setSteps(draft?.steps_target ? String(draft.steps_target) : ''); setRevision(draft?.revision ?? null)
    setSavedAt(draft?.updated_at ?? null); setDirty(false)
    setNote(draft?.note ?? ''); setNoteDirty(false)
  }, [draft?.revision]) // eslint-disable-line react-hooks/exhaustive-deps

  const stepsNum = steps.trim() === '' ? null : Number(steps)
  const stepsBad = stepsNum !== null && (!Number.isInteger(stepsNum) || stepsNum < 1000 || stepsNum > 40000)
  const input = (): DraftInput => ({ templates: picked, actions, steps: stepsBad ? null : stepsNum })
  const touch = () => { setDirty(true); setMsg(null) }

  async function save(): Promise<number | null> {
    setSaving(true)
    try {
      const r = await saveReviewDraft(ws, checkinId, revRef.current, input())
      if (!r.ok) {
        setMsg(r.error)
        if (r.conflict) router.refresh()
        return null
      }
      let rev = r.revision
      if (noteDirty) {
        const n = await saveReviewNote(ws, checkinId, rev, note)
        if (!n.ok) { setRevision(rev); revRef.current = rev; setMsg(n.error); if (n.conflict) router.refresh(); return null }
        rev = n.revision
        setNoteDirty(false)
      }
      setRevision(rev); revRef.current = rev
      setSavedAt(new Date().toISOString()); setDirty(false)
      return rev
    } catch {
      setMsg("We couldn't save. Check your connection and try again.")
      return null
    } finally { setSaving(false) }
  }

  // Saves on its own a moment after the last change.
  useEffect(() => {
    if (!dirty || stepsBad || saving) return
    const t = setTimeout(() => { void save() }, 1500)
    return () => clearTimeout(t)
  }, [dirty, picked, actions, steps, note]) // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl or Cmd + S saves the draft straight away instead of the browser saving the page.
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      void saveRef.current()
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [])

  // Leaving with changes the autosave hasn't stored yet asks first.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // The full-screen editor: the page behind it can't be reached, Escape closes it, and closing goes back to the same
  // place on the page with the button focused.
  function openEditor() {
    readAt.current = window.scrollY
    flushSync(() => setWriting(true))
    noteEl.current?.focus({ preventScroll: true })
  }
  function closeEditor() {
    flushSync(() => setWriting(false))
    window.scrollTo(0, readAt.current)
    opener.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!writing) return
    const off: HTMLElement[] = []
    for (let el: HTMLElement | null = wrap.current; el && el !== document.body; el = el.parentElement) {
      for (const x of el.parentElement?.children ?? []) if (x !== el && x instanceof HTMLElement && !x.inert && !x.classList.contains('toasts')) { x.inert = true; off.push(x) }
    }
    const root = document.documentElement, was = root.style.overflow
    root.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) closeEditor() }
    // Turning a tablet or widening the window puts the editor back beside the evidence.
    const wide = window.matchMedia('(min-width: 1100px)')
    const onWide = () => { if (wide.matches) setWriting(false) }
    document.addEventListener('keydown', onKey); wide.addEventListener('change', onWide)
    return () => { off.forEach((x) => { x.inert = false }); root.style.overflow = was; document.removeEventListener('keydown', onKey); wide.removeEventListener('change', onWide) }
  }, [writing])

  const toggle = (id: string) => { touch(); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? p : [...p, id])) }
  const toggleAction = (id: string) => {
    touch()
    setActions((a) => a.some((x) => x.template_id === id) ? a.filter((x) => x.template_id !== id)
      : a.length >= 5 ? a : [...a, { template_id: id, due_on: addDays(today, 6) }])
  }
  const setDue = (id: string, due: string) => { touch(); setActions((a) => a.map((x) => (x.template_id === id ? { ...x, due_on: due } : x))) }

  const status = saving ? 'Saving…' : dirty ? 'Unsaved changes' : savedAt ? `Draft saved at ${time(savedAt)}` : 'Not saved yet'
  const body = new Map(templates.map((t) => [t.id, t.body]))
  const words = find.trim().toLocaleLowerCase('en-GB').split(/\s+/).filter(Boolean)
  const shows = (t: Template) => !words.length || picked.includes(t.id) || words.every((w) => t.body.toLocaleLowerCase('en-GB').includes(w))
  const shown = templates.filter(shows).length
  const actBody = new Map(actionTemplates.map((t) => [t.id, t.body]))
  const actWords = findAct.trim().toLocaleLowerCase('en-GB').split(/\s+/).filter(Boolean)
  const showsAct = (t: ActionT) => !actWords.length || actions.some((a) => a.template_id === t.id) || actWords.every((w) => t.body.toLocaleLowerCase('en-GB').includes(w))
  const started = !!(note.trim() || picked.length || actions.length || steps || video)
  const first = clientName.split(/\s+/)[0] || clientName

  return (
    <div ref={wrap} className={page ? `replywrap${writing ? ' writing' : ''}` : undefined}
      {...(writing ? { role: 'dialog', 'aria-modal': true, 'aria-label': `Reply to ${clientName}` } : {})}>
    {page ? (
      <div className="writebar">
        <button ref={opener} type="button" className="btn" onClick={openEditor}><Icon name="edit" size={16} /> {started ? 'Continue reply' : 'Write reply'}</button>
      </div>
    ) : null}
    <form className="card panel composer replyform" aria-labelledby="reply-h" onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      if (videoBusy) return setMsg(videoBusy)
      if (!picked.length && !note.trim() && !video) return setMsg('Write a message, choose a saved reply or record a video.')
      if (stepsBad) return setMsg('Enter a steps target between 1,000 and 40,000, or leave it empty.')
      start(async () => {
        const rev = dirty || revRef.current === null ? await save() : revRef.current
        if (rev === null) return
        try {
          const r = await sendReview(ws, checkinId, sendKey.current, rev, true, !!video)
          if (!r.ok) { setMsg(r.error); router.refresh(); return }
          router.push(next && goNext ? next.href : doneHref ?? `/coach/${ws}/checkins`, { scroll: nextLabel !== 'client' })
        } catch { setMsg("We couldn't confirm it was sent. Press Send again: it will only go once.") }
      })
    }}>
      <header className="panelbar">
        <h2 id="reply-h">Reply to {first}</h2>
        <span className={`savestate${dirty ? ' dirty' : ''}`} aria-live="polite">{status}</span>
        {page ? <button type="button" className="iconbtn closewrite" onClick={closeEditor} aria-label="Close reply" title="Close"><Icon name="x" size={18} /></button> : null}
      </header>

      <div className="composerbody">
        {cues.length ? <div className="cues"><span className="small muted">What changed, only you see this</span><ul>{cues.map((x) => <li key={x}>{x}</li>)}</ul></div> : null}
        <label className="notefield">
          <span className="sr">Your message to {first}</span>
          <textarea ref={noteEl} value={note} maxLength={1200} rows={7} onChange={(e) => { touch(); setNoteDirty(true); setNote(e.target.value) }}
            placeholder={`Write to ${first} in your own words: what went well, what to focus on next week.`} />
          <span className="small muted">{note.length} / 1,200</span>
        </label>

        {picked.length || actions.length || (stepsNum && !stepsBad) ? (
          <div className="replyprev">
            <span className="small muted">{note.trim() ? `After your message, ${first} will see` : `${first} will see`}</span>
            {picked.length ? <ol>{picked.map((id) => (
              <li key={id}><span>{body.get(id) ?? 'A saved reply you have since removed'}</span>
                <button type="button" className="iconbtn" aria-label={`Remove: ${body.get(id) ?? 'saved reply'}`} title="Remove" onClick={() => toggle(id)}><Icon name="x" size={14} /></button></li>
            ))}</ol> : null}
            {actions.length ? <ul className="prevacts">{actions.map((a) => (
              <li key={a.template_id}><span className="tick" aria-hidden="true" />
                <span>{actBody.get(a.template_id) ?? 'An action you have since removed'}
                  <label className="due"><span className="small muted">Due</span>
                    <input type="date" aria-label={`Due date: ${actBody.get(a.template_id) ?? 'action'}`} title={shortDay(a.due_on)} value={a.due_on} min={today} max={addDays(today, 28)} onChange={(e) => { if (e.target.value) setDue(a.template_id, e.target.value) }} /></label></span>
                <button type="button" className="iconbtn" aria-label={`Remove: ${actBody.get(a.template_id) ?? 'action'}`} title="Remove" onClick={() => toggleAction(a.template_id)}><Icon name="x" size={14} /></button></li>
            ))}</ul> : null}
            {stepsNum && !stepsBad ? <p className="prevsteps">New steps target: {stepsNum.toLocaleString('en-GB')} a day, from today</p> : null}
          </div>
        ) : null}

        <div className="extras">
          <Extra icon="list" label="Saved replies" count={`${picked.length} of 3`} open={openPart === 'replies'} onToggle={() => flip('replies')}>
            <label className="sr" htmlFor="tpl-find">Search saved replies</label>
            <span className="inputicon tplfind"><Icon name="search" size={15} />
              <input id="tpl-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search saved replies" autoComplete="off" maxLength={60} /></span>
            {picked.length >= 3 ? <p className="small muted">Three is the most in one reply. Remove one to choose another.</p> : null}
            {Object.entries(GROUPS).map(([g, name]) => {
              const list = templates.filter((t) => t.grp === g)
              const vis = list.filter(shows)
              return (
                <fieldset key={g} className="group" hidden={!vis.length}>
                  <legend>{name}</legend>
                  {list.map((t) => (
                    <label className="check" key={t.id} hidden={!shows(t)}>
                      <input type="checkbox" checked={picked.includes(t.id)} disabled={!picked.includes(t.id) && picked.length >= 3} onChange={() => toggle(t.id)} />
                      <span>{t.body}</span>
                    </label>
                  ))}
                </fieldset>
              )
            })}
            {!shown ? <p className="small muted">{templates.length ? <>No saved replies match “{find}”.</> : 'No saved replies yet.'}</p> : null}
          </Extra>

          <Extra icon="target" label="Weekly actions" count={`${actions.length} of 5`} open={openPart === 'actions'} onToggle={() => flip('actions')}>
            <label className="sr" htmlFor="act-find">Search weekly actions</label>
            <span className="inputicon tplfind"><Icon name="search" size={15} />
              <input id="act-find" type="search" value={findAct} onChange={(e) => setFindAct(e.target.value)} placeholder="Search weekly actions" autoComplete="off" maxLength={60} /></span>
            {actions.length >= 5 ? <p className="small muted">Five is the most in one reply. Remove one to choose another.</p> : null}
            <ul className="actpick">
              {actionTemplates.map((t) => {
                const on = actions.some((x) => x.template_id === t.id)
                return (
                  <li key={t.id} className={on ? 'on' : ''} hidden={!showsAct(t)}>
                    <label className="check">
                      <input type="checkbox" checked={on} disabled={!on && actions.length >= 5} onChange={() => toggleAction(t.id)} />
                      <span>{t.body}</span>
                    </label>
                  </li>
                )
              })}
            </ul>
            {!actionTemplates.some(showsAct) ? <p className="small muted">{actionTemplates.length ? <>No weekly actions match “{findAct}”.</> : 'No weekly actions yet.'}</p> : null}
          </Extra>

          <Extra icon="video" label="Video message" count={videoBusy ? 'In progress' : video ? 'Ready' : 'Optional'} open={openPart === 'video' || !!videoBusy} onToggle={() => { if (!videoBusy) flip('video') }}>
            <VideoRecorder ws={ws} checkinId={checkinId} clientFirst={first} initial={initialVideo}
              onChange={(v) => { setVideo(v); setMsg(null) }} onBusy={(b) => { setVideoBusy(b); if (b) setOpenPart('video') }} />
          </Extra>

          <Extra icon="clipboard" label="Steps target" count={stepsNum && !stepsBad ? stepsNum.toLocaleString('en-GB') : currentSteps ? `Now ${currentSteps.toLocaleString('en-GB')}` : 'None set'} open={openPart === 'steps' || stepsBad} onToggle={() => flip('steps')}>
            <label className="field">
              <span>New daily steps target, from today</span>
              <input inputMode="numeric" placeholder={currentSteps ? `Now ${currentSteps.toLocaleString('en-GB')}` : 'No target yet'} value={steps}
                onChange={(e) => { touch(); setSteps(e.target.value.replace(/[^\d]/g, '')) }} aria-invalid={stepsBad} />
            </label>
            {stepsBad ? <p className="small" role="alert">Use a number between 1,000 and 40,000.</p> : null}
          </Extra>
        </div>
      </div>

      <footer className="composerfoot">
        {msg ? <p className="formerr" role="alert">{msg}</p> : <p role="alert" className="sr" />}
        {next ? (
          <label className="check small">
            <input className="nextpick" type="checkbox" checked={goNext} onChange={(e) => setGoNext(e.target.checked)} />
            <span>{nextLabel === 'client' ? `Then go to the next client (${next.name})` : `Then open the next waiting check-in (${next.name})`}</span>
          </label>
        ) : null}
        <div className="row">
          <button className="btn secondary" type="button" disabled={saving || pending || stepsBad} onClick={() => { void save() }} title="Ctrl or Cmd + S">Save draft</button>
          <button className="btn" type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send to client'}</button>
        </div>
      </footer>
    </form>
    </div>
  )
}
