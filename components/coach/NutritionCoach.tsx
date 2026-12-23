'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setNutritionTargets, commentMeal } from '@/app/actions/nutrition'
import { toast } from '@/lib/toast'
import '@/app/nutrition.css'
import type { Targets } from '@/lib/app/nutrition'

const num = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))

// Daily targets from today. Every box is optional; all empty removes the targets.
export function TargetsForm({ ws, client, today, current, readOnly }: { ws: string; client: string; today: string; current: Targets | null; readOnly: boolean }) {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [, start] = useTransition()
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setMsg(null); setState('saving')
    const r = await setNutritionTargets(ws, client, today, new FormData(e.currentTarget))
    if (!r.ok) { setState('idle'); setMsg(r.error); return }
    setState('saved'); toast('Targets saved'); start(() => router.refresh())
  }
  return (
    <form className="ntargets" onSubmit={submit} onChange={() => state === 'saved' && setState('idle')}>
      <fieldset disabled={readOnly}>
        <legend className="sr">Daily targets</legend>
        <label><span>Calories</span><input name="kcal" inputMode="numeric" defaultValue={num(current?.kcal)} /><i>kcal</i></label>
        <label><span>Protein</span><input name="protein" inputMode="decimal" defaultValue={num(current?.protein_g)} /><i>g</i></label>
        <label><span>Carbs</span><input name="carbs" inputMode="decimal" defaultValue={num(current?.carbs_g)} /><i>g</i></label>
        <label><span>Fat</span><input name="fat" inputMode="decimal" defaultValue={num(current?.fat_g)} /><i>g</i></label>
      </fieldset>
      <div className="ntargets-foot">
        <button className="btn" type="submit" disabled={readOnly || state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save targets'}</button>
        <span className="small muted" role="status" aria-live="polite">{msg ?? (state === 'saved' ? 'Saved from today. Only you see these; the client sees their daily totals.' : 'From today. Leave a box empty for no target; empty them all to remove targets.')}</span>
      </div>
    </form>
  )
}

// Feedback on one meal. The client sees it under the meal; it is not a private note.
export function MealFeedback({ ws, client, meal, note }: { ws: string; client: string; meal: string; note: string | null }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(note ?? '')
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const [, start] = useTransition()
  const save = async () => {
    setState('saving')
    const r = await commentMeal(ws, client, meal, text)
    if (!r.ok) { setState('failed'); toast(r.error, 'bad'); return }
    setState('saved'); setOpen(false); start(() => router.refresh())
  }
  if (!open) return (
    <div className="mfb">
      {note ? <p className="mfb-text"><span className="eyebrow">Your feedback (the client sees this)</span>{note}</p> : null}
      <button type="button" className="link small" onClick={() => setOpen(true)}>{note ? 'Edit feedback' : 'Leave feedback'}</button>
      {state === 'saved' ? <span className="small muted" role="status"> Saved</span> : null}
    </div>
  )
  return (
    <div className="mfb editing">
      <label className="small" htmlFor={`fb-${meal}`}>Feedback the client will see</label>
      <textarea id={`fb-${meal}`} rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      <div className="row tight">
        <button type="button" className="btn sm" disabled={state === 'saving'} onClick={save}>{state === 'saving' ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn secondary sm" onClick={() => { setOpen(false); setText(note ?? ''); setState('idle') }}>Cancel</button>
        {state === 'failed' ? <span className="small danger" role="alert">Not saved. Try again.</span> : null}
      </div>
    </div>
  )
}
