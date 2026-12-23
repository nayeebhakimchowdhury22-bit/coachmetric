'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import '@/app/nutrition.css'
import { saveMealPlan } from '@/app/actions/meal-plan'
import { Icon } from '@/components/Icon'
import { toast } from '@/lib/toast'
import { DAY_LABEL, FOODS_MAX, MAX_MEALS, autoKcal, blankMeal, readMeal, toDraftMeal, type DayType, type DraftMeal, type PlanMeal } from '@/lib/app/meal-plan'

type Row = DraftMeal & { id: number }
let ids = 0
const rows = (meals: PlanMeal[]): Row[] => meals.map((m) => ({ ...toDraftMeal(m), id: ++ids }))
const sig = (r: DraftMeal[]) => JSON.stringify(r.map(({ foods, protein, carbs, fat, kcal, auto }) => [foods.trim(), protein, carbs, fat, auto ? '' : kcal]))
const shownKcal = (r: DraftMeal) => (r.auto ? String(autoKcal(r) ?? '') : r.kcal)

// Both kinds of day side by side. Each saves on its own; meals are numbered by their place in the list.
export function MealPlanEditor({ ws, client, training, rest, readOnly }: { ws: string; client: string; training: PlanMeal[]; rest: PlanMeal[]; readOnly: boolean }) {
  const [draft, setDraft] = useState<Record<DayType, Row[]>>(() => ({ training: rows(training), rest: rows(rest) }))
  const [saved, setSaved] = useState<Record<DayType, string>>(() => ({ training: sig(draft.training), rest: sig(draft.rest) }))
  const dirty = sig(draft.training) !== saved.training || sig(draft.rest) !== saved.rest
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const day = (type: DayType) => (
    <Day key={type} ws={ws} client={client} type={type} rows={draft[type]} saved={saved[type]} other={draft[type === 'training' ? 'rest' : 'training']} readOnly={readOnly}
      set={(f) => setDraft((d) => ({ ...d, [type]: f(d[type]) }))} onSaved={(s) => setSaved((x) => ({ ...x, [type]: s }))} />
  )
  return <div className="mpdays">{day('training')}{day('rest')}</div>
}

function Day({ ws, client, type, rows: list, saved, other, set, onSaved, readOnly }: {
  ws: string; client: string; type: DayType; rows: Row[]; saved: string; other: Row[]; set: (f: (r: Row[]) => Row[]) => void; onSaved: (s: string) => void; readOnly: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState<{ id: number; field: string; error: string } | null>(null)
  const [fail, setFail] = useState<string | null>(null)
  const [, start] = useTransition()
  const box = useRef<HTMLElement>(null)
  const name = DAY_LABEL[type], otherType: DayType = type === 'training' ? 'rest' : 'training'
  const dirty = sig(list) !== saved, hadPlan = saved !== '[]'
  const focus = (key: string) => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-f="${key}"]`)?.focus())
  const change = (id: number, patch: Partial<DraftMeal>) => { setBad(null); setFail(null); set((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x))) }
  const add = () => { const m = { ...blankMeal(), id: ++ids }; setBad(null); set((r) => [...r, m]); focus(`${m.id}-foods`) }
  const remove = (id: number) => { setBad(null); set((r) => r.filter((x) => x.id !== id)); focus('add') }
  const copy = () => { setBad(null); set(() => other.map((m) => ({ ...m, id: ++ids }))); focus('add') }

  const save = async () => {
    setFail(null)
    const meals: PlanMeal[] = []
    for (const [i, r] of list.entries()) {
      const m = readMeal(r, i + 1)
      if (!m.ok) { setBad({ id: r.id, field: m.field, error: m.error }); focus(`${r.id}-${m.field}`); return }
      meals.push(m.meal)
    }
    const s = sig(list)
    setBad(null); setBusy(true)
    const r = await saveMealPlan(ws, client, type, meals).catch(() => ({ ok: false as const, error: 'Not saved. Check your connection and try again.' }))
    setBusy(false)
    if (!r.ok) { setFail(r.error); return }
    onSaved(s); toast(meals.length ? `${name} meals saved` : `${name} meals removed`); start(() => router.refresh())
  }

  // Totals add up what is filled in so far.
  const n = (v: string) => { const x = Number(v.replace(',', '.')); return v.trim() && Number.isFinite(x) ? x : 0 }
  const sum = (f: (r: Row) => string) => (Math.round(list.reduce((a, r) => a + n(f(r)), 0) * 10) / 10).toLocaleString('en-GB')
  const num = (r: Row, k: 'protein' | 'carbs' | 'fat' | 'kcal', label: string, unit: string, i: number) => (
    <label>
      <span>{label}</span>
      <input data-f={`${r.id}-${k}`} inputMode={k === 'kcal' ? 'numeric' : 'decimal'} autoComplete="off" value={k === 'kcal' ? shownKcal(r) : r[k]} aria-label={`Meal ${i + 1} ${label.toLowerCase()}, ${unit}`}
        aria-invalid={bad?.id === r.id && bad.field === k ? true : undefined} aria-describedby={bad?.id === r.id && bad.field === k ? `mp-${type}-err` : undefined}
        onChange={(e) => change(r.id, k === 'kcal' ? { kcal: e.target.value, auto: false } : { [k]: e.target.value })}
        onBlur={k === 'kcal' ? () => { if (!r.auto && !r.kcal.trim()) change(r.id, { auto: true }) } : undefined} />
      <i aria-hidden="true">{unit}</i>
    </label>
  )
  return (
    <section ref={box} className="card panel mpday" aria-labelledby={`mp-${type}`}>
      <div className="panelbar"><h2 id={`mp-${type}`}>{name}</h2><span className="small muted">{list.length ? `${list.length} ${list.length === 1 ? 'meal' : 'meals'}` : 'No meals set'}</span></div>
      <fieldset className={`mpbody${list.length ? ' tray' : ''}`} disabled={readOnly || busy}>
        <legend className="sr">{name} meals</legend>
        {!list.length ? <p className="small muted mpempty">{hadPlan ? 'Save to remove these meals. Your client will no longer be asked about them.' : `Add the meals for a ${name.toLowerCase()}. Calories fill in from the protein, carbs and fat.`}</p> : (
          <ol className="mplist">
            {list.map((r, i) => (
              <li key={r.id}>
                <div className="mealbar"><h3>Meal {i + 1}</h3>
                  {readOnly ? null : <button type="button" className="iconbtn sm" aria-label={`Remove meal ${i + 1}`} title="Remove" onClick={() => remove(r.id)}><Icon name="x" size={16} /></button>}</div>
                <label className="mpfoods"><span>What to eat <em className="muted">(optional)</em></span>
                  <textarea data-f={`${r.id}-foods`} rows={2} maxLength={FOODS_MAX} value={r.foods} placeholder="e.g. 60 g oats, 1 scoop whey, a banana" onChange={(e) => change(r.id, { foods: e.target.value })} /></label>
                <div className="mpnums">{num(r, 'protein', 'Protein', 'g', i)}{num(r, 'carbs', 'Carbs', 'g', i)}{num(r, 'fat', 'Fat', 'g', i)}{num(r, 'kcal', 'Calories', 'kcal', i)}</div>
              </li>
            ))}
          </ol>
        )}
        {readOnly ? null : (
          <div className="mpadd">
            {list.length < MAX_MEALS ? <button type="button" data-f="add" className="btn secondary" onClick={add}><Icon name="plus" size={15} /> Add meal {list.length + 1}</button> : <span className="small muted">12 meals is the most for one day.</span>}
            {!list.length && other.length ? <button type="button" className="btn secondary" onClick={copy}>Copy from {DAY_LABEL[otherType].toLowerCase()}</button> : null}
          </div>
        )}
      </fieldset>
      {list.length ? <dl className="mptotal" aria-label={`${name} total`}>
        <div><dt>Protein</dt><dd>{sum((r) => r.protein)} g</dd></div><div><dt>Carbs</dt><dd>{sum((r) => r.carbs)} g</dd></div>
        <div><dt>Fat</dt><dd>{sum((r) => r.fat)} g</dd></div><div><dt>Calories</dt><dd>{sum(shownKcal)}</dd></div>
      </dl> : null}
      {readOnly ? null : (
        <div className="panelfoot mpfoot">
          <button type="button" className="btn" disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : `Save ${name.toLowerCase()}`}</button>
          {bad || fail ? <span id={`mp-${type}-err`} role="alert" className="small mperr">{bad?.error ?? fail}</span> : <span className="small muted" role="status">{dirty ? 'Not saved yet' : hadPlan ? 'Saved. Your client can see these.' : ''}</span>}
        </div>
      )}
    </section>
  )
}
