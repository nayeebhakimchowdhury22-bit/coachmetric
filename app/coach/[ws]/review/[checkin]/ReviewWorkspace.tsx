'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveReviewDraft, sendReview, type DraftInput } from '@/app/actions/coaching'

const GROUPS: Record<string, string> = { encourage: 'Encourage', adjust: 'Adjust', support: 'Support' }
type Template = { id: string; grp: string; body: string }
type ActionT = { id: string; body: string }
type Draft = { revision: number; template_ids: string[]; actions: { template_id: string; due_on: string }[]; steps_target: number | null; updated_at: string } | null

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10)
}
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

export function ReviewWorkspace({ ws, checkinId, templates, actionTemplates, draft, today, currentSteps, next }: {
  ws: string; checkinId: string; templates: Template[]; actionTemplates: ActionT[]; draft: Draft; today: string; currentSteps: number | null
  // The next check-in still waiting for a reply, if any, so the coach can carry on straight away.
  next: { href: string; name: string } | null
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
  const sendKey = useRef<string>('')
  const revRef = useRef(revision)
  revRef.current = revision
  useEffect(() => { sendKey.current = crypto.randomUUID() }, [])

  // A newer draft from the server (after a conflict reload) replaces what's on screen.
  useEffect(() => {
    setPicked(draft?.template_ids ?? []); setActions(draft?.actions ?? [])
    setSteps(draft?.steps_target ? String(draft.steps_target) : ''); setRevision(draft?.revision ?? null)
    setSavedAt(draft?.updated_at ?? null); setDirty(false)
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
      setRevision(r.revision); revRef.current = r.revision
      setSavedAt(new Date().toISOString()); setDirty(false)
      return r.revision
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
  }, [dirty, picked, actions, steps]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) => { touch(); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? p : [...p, id])) }
  const toggleAction = (id: string) => {
    touch()
    setActions((a) => a.some((x) => x.template_id === id) ? a.filter((x) => x.template_id !== id)
      : a.length >= 5 ? a : [...a, { template_id: id, due_on: addDays(today, 6) }])
  }
  const setDue = (id: string, due: string) => { touch(); setActions((a) => a.map((x) => (x.template_id === id ? { ...x, due_on: due } : x))) }

  const status = saving ? 'Saving…' : dirty ? 'Unsaved changes' : savedAt ? `Draft saved at ${time(savedAt)}` : 'Not saved yet'

  return (
    <form className="card composer" onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      if (!picked.length) return setMsg('Choose at least one message.')
      if (stepsBad) return setMsg('Enter a steps target between 1,000 and 40,000, or leave it empty.')
      start(async () => {
        const rev = dirty || revRef.current === null ? await save() : revRef.current
        if (rev === null) return
        try {
          const r = await sendReview(ws, checkinId, sendKey.current, rev)
          if (!r.ok) { setMsg(r.error); router.refresh(); return }
          router.push(next && goNext ? next.href : `/coach/${ws}/checkins`)
        } catch { setMsg("We couldn't confirm it was sent. Press Send again: it will only go once.") }
      })
    }}>
      <div className="spread">
        <h2 style={{ margin: 0 }}>Your reply</h2>
        <span className={`pill ${dirty ? 'grey' : ''}`} aria-live="polite">{status}</span>
      </div>

      <h3>1. Messages <span className="muted small">({picked.length} of 3)</span></h3>
      {Object.entries(GROUPS).map(([g, name]) => (
        <fieldset key={g} className="group">
          <legend>{name}</legend>
          {templates.filter((t) => t.grp === g).map((t) => (
            <label className="check" key={t.id}>
              <input type="checkbox" checked={picked.includes(t.id)} disabled={!picked.includes(t.id) && picked.length >= 3} onChange={() => toggle(t.id)} />
              <span>{t.body}</span>
            </label>
          ))}
        </fieldset>
      ))}

      <h3>2. Actions for this week <span className="muted small">({actions.length} of 5, optional)</span></h3>
      <p className="small muted">Your client sees each action with its due date and ticks it off when done.</p>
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

      <h3>3. Plan change <span className="muted small">(optional)</span></h3>
      <label className="field">
        <span>New daily steps target, from today</span>
        <input inputMode="numeric" placeholder={currentSteps ? `Now ${currentSteps.toLocaleString('en-GB')}` : 'No target yet'} value={steps}
          onChange={(e) => { touch(); setSteps(e.target.value.replace(/[^\d]/g, '')) }} aria-invalid={stepsBad} />
      </label>
      {stepsBad ? <p className="small" role="alert">Use a number between 1,000 and 40,000.</p> : null}

      <p role="alert">{msg}</p>
      {next ? (
        <label className="check small">
          <input className="nextpick" type="checkbox" checked={goNext} onChange={(e) => setGoNext(e.target.checked)} />
          <span>After sending, open the next waiting check-in ({next.name})</span>
        </label>
      ) : null}
      <div className="row">
        <button className="btn secondary" type="button" disabled={saving || pending || stepsBad} onClick={() => { void save() }}>Save draft</button>
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send to client'}</button>
      </div>
      <p className="small muted">You can leave and come back: the draft stays here until you send it. Sending happens once, even if you press it twice.</p>
    </form>
  )
}
