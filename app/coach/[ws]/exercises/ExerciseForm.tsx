'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveExercise, archiveExercise, setReview, type ExerciseInput } from '@/app/actions/exercises'
import { MUSCLES, EQUIPMENT, cap } from '@/lib/app/exercises'

type Initial = { id: string | null; builtIn: boolean; name: string; aliases: string[]; muscle: string; equipment: string; cues: string; instructions: string; video: string }

// Create, edit, or copy an exercise. Saving a built-in creates the coach's own copy and opens it.
export function ExerciseForm({ ws, initial }: { ws: string; initial: Initial }) {
  const router = useRouter()
  const [v, setV] = useState({ ...initial, aliases: initial.aliases.join(', ') })
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const input = (): ExerciseInput => ({ name: v.name, aliases: v.aliases.split(',').map((a) => a.trim()).filter(Boolean),
    muscle: v.muscle as ExerciseInput['muscle'], equipment: v.equipment as ExerciseInput['equipment'], cues: v.cues, instructions: v.instructions, video: v.video })
  const save = (asCopy: boolean) => start(async () => {
    setMsg(null)
    try {
      const data = input()
      const r = await saveExercise(ws, asCopy ? null : initial.id, asCopy ? { ...data, name: `${data.name} (copy)`.slice(0, 60) } : data)
      if (!r.ok) return setMsg(r.error)
      if (r.id && r.id !== initial.id) router.push(`/coach/${ws}/exercises/${r.id}?saved=1`)
      else { setMsg('Saved.'); router.refresh() }
    } catch { setMsg("We couldn't save that. Try again.") }
  })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  return (
    <form className="exform" onSubmit={(e) => { e.preventDefault(); save(false) }}>
      <div className="grid2">
        <div><label htmlFor="x-name">Name</label><input id="x-name" value={v.name} maxLength={60} required onChange={set('name')} /></div>
        <div><label htmlFor="x-aliases">Other names (comma separated)</label><input id="x-aliases" value={v.aliases} onChange={set('aliases')} placeholder="For example, flat bench" /></div>
        <div><label htmlFor="x-muscle">Muscle group</label><select id="x-muscle" value={v.muscle} onChange={set('muscle')}>{MUSCLES.map((m) => <option key={m} value={m}>{cap(m)}</option>)}</select></div>
        <div><label htmlFor="x-eq">Equipment</label><select id="x-eq" value={v.equipment} onChange={set('equipment')}>{EQUIPMENT.map((m) => <option key={m} value={m}>{cap(m)}</option>)}</select></div>
      </div>
      <div className="exnotes">
        <div className="exnote cues">
          <label htmlFor="x-cues">Coaching cues</label>
          <p className="hint" id="x-cues-hint">Short reminders your client sees with the exercise. One per line.</p>
          <textarea id="x-cues" rows={4} maxLength={600} value={v.cues} onChange={set('cues')} aria-describedby="x-cues-hint x-cues-count"
            placeholder={'Brace before you move\nKeep your hips square\nBreathe out on the way up'} />
          <p className={`count${v.cues.length > 540 ? ' near' : ''}`} id="x-cues-count">{v.cues.length} / 600</p>
        </div>
        <div className="exnote">
          <label htmlFor="x-ins">Instructions</label>
          <p className="hint" id="x-ins-hint">Step-by-step set-up and movement. One step per line.</p>
          <textarea id="x-ins" rows={4} maxLength={1500} value={v.instructions} onChange={set('instructions')} aria-describedby="x-ins-hint x-ins-count"
            placeholder={'Set up on all fours\nLift one leg behind you\nPush over with control'} />
          <p className={`count${v.instructions.length > 1350 ? ' near' : ''}`} id="x-ins-count">{v.instructions.length} / 1,500</p>
        </div>
      </div>
      <label htmlFor="x-video">Demonstration link (optional)</label>
      <input id="x-video" type="url" value={v.video} onChange={set('video')} placeholder="https://" />
      <p className="small muted">Use your own video or one you have permission to share.</p>
      <p>
        <button className="btn" type="submit" disabled={pending}>{initial.builtIn ? 'Save as my copy' : initial.id ? 'Save changes' : 'Create exercise'}</button>{' '}
        {initial.id ? <button className="btn secondary" type="button" disabled={pending} onClick={() => save(true)}>Duplicate</button> : null}{' '}
        <span role="status" className="small">{msg}</span>
      </p>
    </form>
  )
}

export function ExerciseStatus({ ws, id, archived, needsReview }: { ws: string; id: string; archived: boolean; needsReview: boolean }) {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => start(async () => {
    setMsg(null)
    try { const r = await fn(); if (!r.ok) return setMsg(r.error ?? null); setMsg(done); router.refresh() } catch { setMsg("We couldn't save that. Try again.") }
  })
  return (
    <p>
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => run(() => setReview(ws, id, !needsReview), needsReview ? 'Marked as reviewed.' : 'Marked as needs review.')}>
        {needsReview ? 'Mark as reviewed' : 'Mark as needs review'}</button>{' '}
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => run(() => archiveExercise(ws, id, !archived), archived ? 'Restored.' : 'Archived. Programmes and history that use it are unchanged.')}>
        {archived ? 'Restore' : 'Archive'}</button>{' '}
      <span role="status" className="small">{msg}</span>
    </p>
  )
}
