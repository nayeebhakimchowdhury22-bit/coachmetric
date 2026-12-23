'use client'
import { useId, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import '@/app/nutrition.css'
import { COMMENT_MAX, answerText, DAY_LABEL, DAY_TYPES, grams, planTotals, type MealDay, type PlanMeal } from '@/lib/app/meal-plan'
import { focusMissing, keptFor, mealDraft, sameAnswer, useMealLog, type MealDraft, type MealLogState } from './use-meal-log'

const Nums = ({ m }: { m: Omit<PlanMeal, 'foods'> }) => (
  <span className="pm-n"><span><b>{m.kcal.toLocaleString('en-GB')}</b> kcal</span><span>Protein <b>{grams(m.protein_g)}</b></span><span>Carbs <b>{grams(m.carbs_g)}</b></span><span>Fat <b>{grams(m.fat_g)}</b></span></span>
)

// Kind of day, then each of its meals with its own Yes or No, and an optional comment for the day.
export function MealFields({ day, d, set, error, disabled, focus }: { day: MealDay; d: MealDraft; set: (d: MealDraft) => void; error?: string | null; disabled?: boolean; focus?: boolean }) {
  const id = useId()
  const meals = d.type ? day.plans[d.type] : null
  return (
    <div className="mealq">
      <fieldset disabled={disabled}>
        <legend>What kind of day is it?</legend>
        <div className="mealq-opts">
          {DAY_TYPES.map((t) => <label key={t}><input type="radio" name={`${id}-t`} checked={d.type === t} onChange={() => set({ ...d, type: t, kept: keptFor(day, t) })} /><span>{DAY_LABEL[t]}</span></label>)}
        </div>
      </fieldset>
      {d.type && !meals ? <p className="mealq-none">Your coach hasn’t set meals for a {DAY_LABEL[d.type].toLowerCase()}, so there is nothing to answer.</p> : null}
      {meals ? (
        <>
          <div role="group" aria-labelledby={`${id}-q`}>
            <p className="mealq-q" id={`${id}-q`}>Did you stick to each meal?</p>
            <ol className="pm" role="list">
              {meals.map((m, i) => (
                <li key={`${d.type}-${i}`} {...(d.kept[i] === null ? { 'data-missing': '' } : {})}>
                  <div className="mealbar"><strong>Meal {i + 1}</strong></div>
                  <div className="pm-m">{m.foods ? <span className="pm-f">{m.foods}</span> : null}<Nums m={m} /></div>
                  <fieldset disabled={disabled} aria-describedby={error && d.kept[i] === null ? `${id}-e` : undefined}>
                    <legend className="sr">Did you stick to Meal {i + 1}?</legend>
                    <div className="mealq-opts">
                      {[true, false].map((y) => <label key={String(y)}><input type="radio" name={`${id}-${i}`} value={y ? 'yes' : 'no'} checked={d.kept[i] === y} onChange={() => set({ ...d, kept: d.kept.map((k, n) => (n === i ? y : k)) })} {...(focus && y && !i ? { 'data-autofocus': '' } : {})} /><span>{y ? 'Yes' : 'No'}</span></label>)}
                    </div>
                  </fieldset>
                </li>
              ))}
              {meals.length > 1 ? <li className="pm-t"><strong>Planned for the day</strong><Nums m={planTotals(meals)} /></li> : null}
            </ol>
          </div>
          <label className="mealq-c"><span>Comment <em>(optional)</em></span>
            <textarea rows={2} maxLength={COMMENT_MAX} disabled={disabled} value={d.comment} placeholder="Anything your coach should know" onChange={(e) => set({ ...d, comment: e.target.value })} /></label>
        </>
      ) : null}
      {error ? <p id={`${id}-e`} role="alert" className="mealq-e">{error}</p> : null}
    </div>
  )
}

// The open form, for wider screens and the Nutrition page. Nothing is sent until Save.
export function MealAnswerForm({ log, readOnly, title }: { log: MealLogState; readOnly: boolean; title: string }) {
  const router = useRouter()
  const day = log.day!
  const [d, setD] = useState(() => mealDraft(day))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [, start] = useTransition()
  const was = mealDraft(day), changed = !sameAnswer(d, was)
  const save = async () => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(null)
    const r = await log.save(d)
    lock.current = false; setBusy(false)
    if (!r.ok) { setError(r.error); return focusMissing('.mealform2') }
    start(() => router.refresh())
  }
  return (
    <form className="mealform2" aria-label={title} noValidate onSubmit={(e) => { e.preventDefault(); void save() }}>
      <div className="mealform2-h"><h3>{title}</h3>{day.answer ? <span className={`sbadge ${day.answer.adhered ? 'reviewed' : 'skip'}`}>{answerText(day.answer)}{day.answer.meals_kept && day.answer.meals.length > 1 ? ' meals' : ''}</span> : day.asked && !readOnly ? <span className="sbadge pending">Needs an answer</span> : null}</div>
      <MealFields day={day} d={d} set={(x) => { setD(x); setError(null) }} error={error} disabled={readOnly || busy} />
      {readOnly || !(d.type && day.plans[d.type]) ? null : (
        <div className="mealform2-f"><button type="submit" className="btn" disabled={busy || (!!day.answer && !changed)}>{busy ? 'Saving…' : 'Save answer'}</button>
          <span className="small muted" role="status">{day.answer && !changed ? 'Saved. Your coach can see this.' : ''}</span></div>
      )}
    </form>
  )
}

// On the Nutrition page: the coach's meals for the date, with the same question as the daily log.
export function MealPlanCard({ ws, date, day, readOnly }: { ws: string; date: string; day: MealDay; readOnly: boolean }) {
  const log = useMealLog(ws, date, day)
  return log.day ? <section className="nplan"><MealAnswerForm log={log} readOnly={readOnly} title="Meals from your coach" /></section> : null
}
