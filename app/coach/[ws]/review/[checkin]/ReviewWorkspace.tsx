'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { Icon } from '@/components/Icon'
import { useRouter } from 'next/navigation'
import { saveReviewDraft, saveReviewNote, sendReview, type DraftInput } from '@/app/actions/coaching'
import { DraftPanel } from '@/components/ai/DraftPanel'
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

export function ReviewWorkspace({ ws, checkinId, clientName, templates, actionTemplates, draft, today, currentSteps, next, doneHref, nextLabel = 'check-in', ai, video: initialVideo = null }: {
  ws: string; checkinId: string; clientName: string; templates: Template[]; actionTemplates: ActionT[]; draft: Draft; today: string; currentSteps: number | null
  // The next check-in still waiting for a reply, if any, so the coach can carry on straight away.
  next: { href: string; name: string } | null
  doneHref?: string // where to go after sending when there is no next one (default: the check-ins list)
  nextLabel?: 'check-in' | 'client'
  // AI assistance on: a personal note on the reply and a suggested draft beside it. Absent, nothing changes.
  ai?: { clientId: string }
  // A video already recorded for this reply (not sent yet).
  video?: ReplyVideo | null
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
  const [fromAi, setFromAi] = useState(false)
  const [checked, setChecked] = useState(false)
  const [video, setVideo] = useState<ReplyVideo | null>(initialVideo)
  const [videoBusy, setVideoBusy] = useState<string | null>(null)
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
      if (ai && noteDirty) {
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
  const first = clientName.split(/\s+/)[0] || clientName

  return (
    <form className="card panel composer" aria-labelledby="reply-h" onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      if (videoBusy) return setMsg(videoBusy)
      if (!picked.length && !(ai && note.trim()) && !video) return setMsg(ai ? 'Choose at least one message, write a personal note or record a video.' : 'Choose at least one message or record a video.')
      if (ai && fromAi && note.trim() && !checked) return setMsg(`Tick the box to confirm you have read the note and it is right for ${clientName}.`)
      if (stepsBad) return setMsg('Enter a steps target between 1,000 and 40,000, or leave it empty.')
      start(async () => {
        const rev = dirty || revRef.current === null ? await save() : revRef.current
        if (rev === null) return
        try {
          const r = await sendReview(ws, checkinId, sendKey.current, rev, !!ai, !!video)
          if (!r.ok) { setMsg(r.error); router.refresh(); return }
          router.push(next && goNext ? next.href : doneHref ?? `/coach/${ws}/checkins`, { scroll: nextLabel !== 'client' })
        } catch { setMsg("We couldn't confirm it was sent. Press Send again: it will only go once.") }
      })
    }}>
      <header className="panelbar">
        <h2 id="reply-h">Your reply</h2>
        <span className={`savestate${dirty ? ' dirty' : ''}`} aria-live="polite">{status}</span>
      </header>

      <div className="composerbody">
        <section className="cmpsec" aria-labelledby="msg-h">
          <div className="cmphead"><h3 id="msg-h">Messages</h3><span className="small muted">{picked.length} of 3{video ? ', optional with a video' : ''}</span></div>
          {picked.length ? (
            <div className="replyprev">
              <span className="small muted">{first} will read</span>
              <ol>{picked.map((id) => (
                <li key={id}><span>{body.get(id)}</span>
                  <button type="button" className="iconbtn" aria-label={`Remove: ${body.get(id)}`} title="Remove" onClick={() => toggle(id)}><Icon name="x" size={14} /></button></li>
              ))}</ol>
            </div>
          ) : null}
          <label className="sr" htmlFor="tpl-find">Filter messages</label>
          <span className="inputicon tplfind"><Icon name="search" size={15} />
            <input id="tpl-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filter messages" autoComplete="off" maxLength={60} /></span>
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
          {!shown ? <p className="small muted">No messages match “{find}”.</p> : null}
        </section>

        <VideoRecorder ws={ws} checkinId={checkinId} clientFirst={first} initial={initialVideo}
          onChange={(v) => { setVideo(v); setMsg(null) }} onBusy={setVideoBusy} />

        {ai ? (
          <section className="cmpsec ainote" aria-labelledby="note-h">
            <div className="cmphead"><h3 id="note-h">Personal note</h3><span className="small muted">optional, shown above your messages</span></div>
            <DraftPanel ws={ws} checkinId={checkinId} clientId={ai.clientId} clientName={first} noteEmpty={!note.trim()}
              onInsert={(t, mode) => { touch(); setNoteDirty(true); setFromAi(true); setChecked(false); setNote((n) => (mode === 'append' && n.trim() ? `${n.trimEnd()}\n\n${t}` : t).slice(0, 1200)) }} />
            <label className="field">
              <span>Your note to {first}</span>
              <textarea value={note} maxLength={1200} onChange={(e) => { touch(); setNoteDirty(true); setChecked(false); setNote(e.target.value) }} placeholder="Write in your own words, or insert the suggested reply and edit it." />
            </label>
            {fromAi && note.trim() ? (
              <label className="check small"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /><span>I have read this note and it is right for {clientName}</span></label>
            ) : null}
          </section>
        ) : null}

        <section className="cmpsec" aria-labelledby="act-h">
          <div className="cmphead"><h3 id="act-h">Actions for this week</h3><span className="small muted">{actions.length} of 5, optional</span></div>
          <ul className="actpick">
            {actionTemplates.map((t) => {
              const a = actions.find((x) => x.template_id === t.id)
              return (
                <li key={t.id} className={a ? 'on' : ''}>
                  <label className="check">
                    <input type="checkbox" checked={!!a} disabled={!a && actions.length >= 5} onChange={() => toggleAction(t.id)} />
                    <span>{t.body}</span>
                  </label>
                  {a ? (
                    <label className="due">
                      <span className="small muted">Due</span>
                      <input type="date" value={a.due_on} min={today} max={addDays(today, 28)} onChange={(e) => setDue(t.id, e.target.value)} />
                    </label>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </section>

        <section className="cmpsec" aria-labelledby="plan-h">
          <div className="cmphead"><h3 id="plan-h">Plan change</h3><span className="small muted">optional</span></div>
          <label className="field">
            <span>New daily steps target, from today</span>
            <input inputMode="numeric" placeholder={currentSteps ? `Now ${currentSteps.toLocaleString('en-GB')}` : 'No target yet'} value={steps}
              onChange={(e) => { touch(); setSteps(e.target.value.replace(/[^\d]/g, '')) }} aria-invalid={stepsBad} />
          </label>
          {stepsBad ? <p className="small" role="alert">Use a number between 1,000 and 40,000.</p> : null}
        </section>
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
          <button className="btn" type="submit" disabled={pending}>{pending ? 'Sending…' : ai ? `Send to ${first}` : 'Send to client'}</button>
        </div>
      </footer>
    </form>
  )
}
