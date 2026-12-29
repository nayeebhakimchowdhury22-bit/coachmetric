'use client'
import { useMemo, useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { saveCheckinForm, discardCheckinFormDraft } from '@/app/actions/coaching'
import { discardCustomDraft, saveCustomForm } from '@/app/actions/forms'
import type { FormQuestionInput } from '@/lib/app/form-schema'
import { CheckinField } from '@/components/CheckinFields'
import { toast } from '@/lib/toast'
import { KINDS, type AnswerValue, type FieldKind, type FormQuestion } from '@/lib/app/forms'

type Draft = { id: number; key?: string; prompt: string; kind: FieldKind; required: boolean; options: string[]; min: string; max: string; unit: string }
let seq = 0
const fromQ = (q: FormQuestion): Draft => ({
  id: ++seq, key: q.key, prompt: q.prompt, kind: q.kind, required: q.required, options: q.options.map((o) => o.label),
  min: q.min === null ? '' : String(q.min), max: q.max === null ? '' : String(q.max), unit: q.unit ?? '',
})
// New questions get a random letters-only key so they never clash with questions already on the form.
const newKey = () => 'q_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => String.fromCharCode(97 + (b % 26))).join('')
const blank = (kind: FieldKind = 'choice'): Draft => ({ id: ++seq, key: newKey(), prompt: '', kind, required: true, options: ['', ''], min: '0', max: '10', unit: '' })

// Turns the editor rows into what the preview shows.
function toPreview(d: Draft, i: number): FormQuestion {
  const opts = d.kind === 'yesno' ? ['Yes', 'No'] : d.kind === 'choice' || d.kind === 'multi' ? d.options : []
  return {
    key: d.key ?? `p_${i}`, prompt: d.prompt || 'Untitled question', kind: d.kind, required: d.required,
    options: opts.map((l, j) => ({ key: `o${j + 1}`, label: l || `Option ${j + 1}` })),
    min: d.min === '' ? null : Number(d.min), max: d.max === '' ? null : Number(d.max), unit: d.unit || null,
  }
}

// `formId` is the coach's own form being edited, missing until a new one is first saved. `attachments` sits at the bottom
// of the form and saves on its own.
export function FormBuilder({ ws, purpose = 'checkin', formId = null, initialName, initial, hasDraft, liveVersion, attachments }: {
  ws: string; purpose?: 'checkin' | 'intake' | 'custom'; formId?: string | null; attachments?: ReactNode; initialName: string; initial: FormQuestion[]; hasDraft: boolean; liveVersion: number | null
}) {
  const router = useRouter()
  const [name, setName] = useState(initialName)
  const [rows, setRows] = useState<Draft[]>(() => initial.length ? initial.map(fromQ) : [blank('text')])
  const [dirty, setDirty] = useState(false)
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null)
  const [tab, setTab] = useState<'edit' | 'preview'>('edit')
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({})
  const [pending, start] = useTransition()
  const preview = useMemo(() => rows.map(toPreview), [rows])

  const edit = (id: number, patch: Partial<Draft>) => { setDirty(true); setMsg(null); setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x))) }
  const move = (i: number, by: number) => { setDirty(true); setRows((r) => { const n = [...r]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x!); return n }) }
  const remove = (id: number) => { setDirty(true); setRows((r) => r.filter((x) => x.id !== id)) }

  const payload = (): FormQuestionInput[] => rows.map((d) => ({
    ...(d.key ? { key: d.key } : {}), prompt: d.prompt.trim(), kind: d.kind, required: d.required,
    ...(d.kind === 'choice' || d.kind === 'multi' ? { options: d.options.map((o) => o.trim()) } : {}),
    ...(d.kind === 'number' ? { min: Number(d.min), max: Number(d.max), ...(d.unit.trim() ? { unit: d.unit.trim() } : {}) } : {}),
  }))
  const check = (): string | null => {
    if (!name.trim()) return 'Give the form a name.'
    if (!rows.length) return 'Add at least one question.'
    if (rows.length > 15) return 'A form can have up to 15 questions.'
    const i = rows.findIndex((d) => !d.prompt.trim())
    if (i >= 0) return `Question ${i + 1} needs some wording.`
    const c = rows.findIndex((d) => (d.kind === 'choice' || d.kind === 'multi') && (d.options.filter((o) => o.trim()).length !== d.options.length || d.options.length < 2))
    if (c >= 0) return `Question ${c + 1} needs at least 2 options, none empty.`
    const n = rows.findIndex((d) => d.kind === 'number' && (d.min === '' || d.max === '' || Number(d.min) >= Number(d.max)))
    if (n >= 0) return `Question ${n + 1} needs a lowest value below the highest value.`
    if (!rows.some((d) => d.required)) return 'Make at least one question required.'
    return null
  }
  const save = (publish: boolean) => {
    const bad = check(); if (bad) return setMsg({ text: bad })
    start(async () => {
      try {
        const r = purpose === 'custom' ? await saveCustomForm(ws, formId, name, payload(), publish) : await saveCheckinForm(ws, name, payload(), publish, purpose)
        const saved = 'form' in r ? r.form : undefined
        // A new form now has its own tab. It opens there, ready to send.
        if (purpose === 'custom' && !formId && saved) {
          setDirty(false)
          toast(publish && r.ok ? 'Form published. Choose who to send it to.' : 'Draft saved')
          return router.replace(`/coach/${ws}/forms?form=${saved}`)
        }
        if (!r.ok) return setMsg({ text: r.error })
        setDirty(false)
        setMsg({ ok: true, text: publish ? purpose === 'custom' ? 'Published. Clients you send it to from now on get this version.' : purpose === 'intake' ? 'Published. New clients answer these when they join.' : 'Published. Clients see this form from their next check-in.' : purpose === 'custom' ? 'Draft saved. Publish it before you send it.' : 'Draft saved. Clients still see the live form until you publish.' })
        router.refresh()
      } catch { setMsg({ text: "We couldn't save. Check your connection and try again." }) }
    })
  }

  return (
    <div className="builder">
      <div className="segtabs only-phone" role="tablist" aria-label="Form view">
        <button type="button" role="tab" aria-selected={tab === 'edit'} onClick={() => setTab('edit')}>Edit</button>
        <button type="button" role="tab" aria-selected={tab === 'preview'} onClick={() => setTab('preview')}>Preview</button>
      </div>
      <div className="buildgrid">
        <section className={`card ${tab === 'preview' ? 'hide-phone' : ''}`} aria-label="Edit form">
          <label className="field"><span>Form name</span>
            <input value={name} maxLength={60} placeholder={purpose === 'custom' ? 'e.g. Injury report' : undefined} onChange={(e) => { setDirty(true); setName(e.target.value) }} />
          </label>
          <ol className="qlist">
            {rows.map((d, i) => (
              <li key={d.id} className="qcard">
                <div className="qhead">
                  <strong className="qnum">Question {i + 1}</strong>
                  <span className="row" style={{ gap: 4 }}>
                    <button type="button" className="iconbtn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move question ${i + 1} up`}>↑</button>
                    <button type="button" className="iconbtn" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label={`Move question ${i + 1} down`}>↓</button>
                    <button type="button" className="iconbtn" onClick={() => remove(d.id)} aria-label={`Remove question ${i + 1}`}>✕</button>
                  </span>
                </div>
                <label className="field"><span className="sr">Question {i + 1} wording</span>
                  <input value={d.prompt} maxLength={140} placeholder="What do you want to ask?" onChange={(e) => edit(d.id, { prompt: e.target.value })} />
                </label>
                <div className="row">
                  <label className="field"><span className="small">Answer type</span>
                    <select value={d.kind} onChange={(e) => edit(d.id, { kind: e.target.value as FieldKind, options: d.options.length >= 2 ? d.options : ['', ''] })}>
                      {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                    </select>
                  </label>
                  <label className="check" style={{ margin: '22px 0 0' }}>
                    <input type="checkbox" checked={d.required} onChange={(e) => edit(d.id, { required: e.target.checked })} /><span>Required</span>
                  </label>
                </div>
                {d.kind === 'choice' || d.kind === 'multi' ? (
                  <div className="opts">
                    {d.options.map((o, j) => (
                      <div className="row" key={j} style={{ gap: 6 }}>
                        <input value={o} maxLength={60} placeholder={`Option ${j + 1}`} aria-label={`Question ${i + 1} option ${j + 1}`}
                          onChange={(e) => edit(d.id, { options: d.options.map((x, k) => (k === j ? e.target.value : x)) })} />
                        {d.options.length > 2 ? <button type="button" className="iconbtn" onClick={() => edit(d.id, { options: d.options.filter((_, k) => k !== j) })} aria-label={`Remove option ${j + 1}`}>✕</button> : null}
                      </div>
                    ))}
                    {d.options.length < 8 ? <button type="button" className="link" onClick={() => edit(d.id, { options: [...d.options, ''] })}>+ Add option</button> : null}
                  </div>
                ) : null}
                {d.kind === 'number' ? (
                  <div className="row">
                    <label className="field"><span className="small">Lowest</span><input inputMode="decimal" value={d.min} onChange={(e) => edit(d.id, { min: e.target.value })} /></label>
                    <label className="field"><span className="small">Highest</span><input inputMode="decimal" value={d.max} onChange={(e) => edit(d.id, { max: e.target.value })} /></label>
                    <label className="field"><span className="small">Unit (optional)</span><input value={d.unit} maxLength={12} placeholder="e.g. L" onChange={(e) => edit(d.id, { unit: e.target.value })} /></label>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
          {rows.length < 15 ? (
            <div className="row">
              <button type="button" className="btn secondary" onClick={() => { setDirty(true); setRows((r) => [...r, blank()]) }}>+ Add question</button>
              <button type="button" className="btn secondary" onClick={() => { setDirty(true); setRows((r) => [...r, blank('text')]) }}>+ Add free text question</button>
            </div>
          ) : null}
          {attachments}
          <p role="alert" className={msg?.ok ? 'okmsg' : undefined}>{msg?.text}</p>
          <div className="row">
            <button type="button" className="btn secondary" disabled={pending} onClick={() => save(false)}>Save draft</button>
            <button type="button" className="btn" disabled={pending} onClick={() => save(true)}>{pending ? 'Saving…' : liveVersion ? `Publish as version ${liveVersion + 1}` : 'Publish form'}</button>
            {hasDraft ? (
              <button type="button" className="link" disabled={pending} onClick={() => start(async () => { 
                if (purpose !== 'custom') { const r = await discardCheckinFormDraft(ws, purpose); if (!r.ok) setMsg({ text: r.error }); else window.location.reload(); return }
                // A form that was never published goes with its draft.
                const r = await discardCustomDraft(ws, formId!); if (!r.ok) setMsg({ text: r.error }); else if (r.kept) window.location.reload(); else window.location.assign(`/coach/${ws}/forms`)
              })}>Discard draft</button>
            ) : null}
          </div>
          {dirty ? <p className="small muted">You have unsaved changes.</p> : null}
        </section>
        <section className={`card preview ${tab === 'edit' ? 'hide-phone' : ''}`} aria-label="Preview">
          <p className="eyebrow">Preview: what your client sees</p>
          <h2 style={{ marginTop: 4 }}>{name || (purpose === 'custom' ? 'Your form' : purpose === 'intake' ? 'Getting started' : 'Weekly check-in')}</h2>
          {preview.map((q, i) => (
            <CheckinField key={rows[i]!.id} q={q} value={answers[q.key]}
              onChange={(v) => setAnswers((a) => { const n = { ...a }; if (v === undefined) delete n[q.key]; else n[q.key] = v; return n })} />
          ))}
          <button className="btn" type="button" disabled>{purpose === 'intake' ? 'Send my answers' : 'Send to my coach'}</button>
        </section>
      </div>
    </div>
  )
}
