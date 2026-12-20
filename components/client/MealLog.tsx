'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Icon } from '../Icon'
import { saveMeal, deleteMeal } from '@/app/actions/nutrition'
import { hhmm, fmt, type Meal } from '@/lib/app/nutrition'
import { toast } from '@/lib/toast'
import '@/app/nutrition.css'

const src = (ws: string, id: string, size: 'thumb' | 'full' = 'thumb') => `/meal-photo/${ws}/${id}${size === 'thumb' ? '?s=thumb' : ''}`
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const num = (v: number | null) => (v === null ? '' : String(v))

// Shrinks a camera photo before sending it; the server checks and redraws it again.
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86))
    if (out) return out
  } catch { /* send the file as it is and let the server decide */ }
  return file
}

function MealForm({ ws, date, meal, onDone }: { ws: string; date: string; meal: Meal | null; onDone: () => void }) {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'saving'>('idle')
  const [, start] = useTransition()
  const form = useRef<HTMLFormElement>(null)
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setMsg(null); setState('saving')
    const fd = new FormData(e.currentTarget)
    const file = fd.get('photo')
    if (file instanceof File && file.size > 0) fd.set('photo', await shrink(file), 'meal.jpg')
    const r = await saveMeal(ws, fd)
    setState('idle')
    if (!r.ok) { setMsg(r.error); return }
    toast(meal ? 'Meal updated' : 'Meal added')
    start(() => router.refresh())
    onDone()
  }
  const id = meal?.id ?? 'new'
  return (
    <form ref={form} className="mealform" onSubmit={submit} aria-label={meal ? `Edit ${meal.name}` : 'Add a meal'}>
      <input type="hidden" name="date" value={date} />
      {meal ? <input type="hidden" name="id" value={meal.id} /> : null}
      <div className="mf-row2">
        <label className="mf-time"><span>Time</span><input type="time" name="time" required defaultValue={meal ? hhmm(meal.eaten_at) : nowHM()} /></label>
        <label className="mf-name"><span>What you ate</span><input name="name" required maxLength={80} defaultValue={meal?.name ?? ''} placeholder="e.g. Chicken wrap and an apple" autoFocus={!meal} /></label>
      </div>
      <fieldset className="mf-nums">
        <legend>Numbers <span className="muted">(optional: leave empty if you don&apos;t know)</span></legend>
        <label><span>Calories</span><input name="kcal" inputMode="numeric" defaultValue={num(meal?.kcal ?? null)} aria-describedby={`mf-hint-${id}`} /><i>kcal</i></label>
        <label><span>Protein</span><input name="protein" inputMode="decimal" defaultValue={num(meal?.protein_g ?? null)} /><i>g</i></label>
        <label><span>Carbs</span><input name="carbs" inputMode="decimal" defaultValue={num(meal?.carbs_g ?? null)} /><i>g</i></label>
        <label><span>Fat</span><input name="fat" inputMode="decimal" defaultValue={num(meal?.fat_g ?? null)} /><i>g</i></label>
      </fieldset>
      <p id={`mf-hint-${id}`} className="small muted mf-hint">An empty box means not logged. It never counts as zero.</p>
      <label className="mf-note"><span>Note</span><textarea name="note" rows={2} maxLength={500} defaultValue={meal?.note ?? ''} placeholder="How it went, how hungry you were…" /></label>
      <label className="mf-photo"><span>Photo</span><input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/*" /></label>
      {meal?.has_photo ? <label className="mf-check"><input type="checkbox" name="removePhoto" value="1" /> Remove the current photo</label> : null}
      <p role="status" aria-live="polite" className="mf-msg">{msg}</p>
      <div className="mf-acts">
        <button className="btn" type="submit" disabled={state === 'saving'}>{state === 'saving' ? 'Saving…' : meal ? 'Save changes' : 'Add meal'}</button>
        <button className="btn secondary" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

// The day's meals in the order they were eaten. Tap a meal to edit it; the coach's feedback sits under it.
export function MealLog({ ws, date, meals, canLog, isToday }: { ws: string; date: string; meals: Meal[]; canLog: boolean; isToday: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState<string | null>(null) // meal id, 'new' or null
  const [arm, setArm] = useState<string | null>(null)
  const [gone, setGone] = useState<string[]>([])
  const [, start] = useTransition()
  const remove = async (m: Meal) => {
    if (arm !== m.id) { setArm(m.id); return }
    const r = await deleteMeal(ws, m.id)
    setArm(null)
    if (!r.ok) { toast(r.error, 'bad'); return }
    setGone((g) => [...g, m.id]); toast('Meal removed'); setOpen(null)
    start(() => router.refresh())
  }
  return (
    <section className="meals" aria-labelledby="meals-h">
      <div className="meals-head">
        <h2 id="meals-h">Meals</h2>
        {canLog && open !== 'new' ? <button className="btn" type="button" onClick={() => setOpen('new')}><Icon name="plus" size={16} /> Add meal</button> : null}
      </div>
      {open === 'new' ? <div className="mealcard editing"><MealForm ws={ws} date={date} meal={null} onDone={() => setOpen(null)} /></div> : null}
      {meals.some((m) => !gone.includes(m.id)) ? (
        <ol className="mealline">
          {meals.filter((m) => !gone.includes(m.id)).map((m) => (
            <li key={m.id} className="mealcard">
              {open === m.id ? (
                <>
                  <MealForm ws={ws} date={date} meal={m} onDone={() => setOpen(null)} />
                  <button type="button" className={`link small danger mf-del${arm === m.id ? ' armed' : ''}`} onClick={() => remove(m)}>{arm === m.id ? 'Press again to remove this meal' : 'Remove meal'}</button>
                </>
              ) : (
                <>
                  <span className="mtime">{hhmm(m.eaten_at)}</span>
                  <div className="mbody">
                    <div className="mltop">
                      <h3>{m.name}</h3>
                      {canLog ? <button type="button" className="iconbtn sm" aria-label={`Edit ${m.name}`} onClick={() => { setArm(null); setOpen(m.id) }}><Icon name="edit" size={16} /></button> : null}
                    </div>
                    <p className="mnums">
                      {m.kcal !== null ? <span><b>{fmt(m.kcal)}</b> kcal</span> : <span className="muted">Calories not logged</span>}
                      {m.protein_g !== null ? <span>P <b>{fmt(m.protein_g)}</b> g</span> : null}
                      {m.carbs_g !== null ? <span>C <b>{fmt(m.carbs_g)}</b> g</span> : null}
                      {m.fat_g !== null ? <span>F <b>{fmt(m.fat_g)}</b> g</span> : null}
                    </p>
                    {m.note ? <p className="mnote">{m.note}</p> : null}
                    {m.coach_note ? (
                      <div className="mcoach" aria-label="Feedback from your coach">
                        <span className="eyebrow">From your coach</span>
                        <p>{m.coach_note}</p>
                      </div>
                    ) : null}
                  </div>
                  {m.has_photo ? (
                    <a className="mphoto" href={src(ws, m.id, 'full')} target="_blank" rel="noopener">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src(ws, m.id)} alt={`Photo of ${m.name}`} loading="lazy" />
                    </a>
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ol>
      ) : open !== 'new' ? (
        <div className="meals-empty">
          <p><strong>{isToday ? 'No meals logged yet today.' : 'No meals logged on this day.'}</strong></p>
          <p className="small muted">{canLog ? 'Add what you eat as you go. Numbers are optional: a name and a time are enough.' : 'Meals can only be added for the last 30 days.'}</p>
        </div>
      ) : null}
    </section>
  )
}
