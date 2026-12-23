import '@/app/nutrition.css'
import { answerText, DAY_LABEL, mealCount, planTotals, type MealAnswer } from '@/lib/app/meal-plan'

const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

// The client's own Yes or No for each meal, day by day, with their comment and the meals it was about. `days` lists every day of a
// week, so a day without an answer says so instead of going missing.
export function MealAnswers({ rows, days }: { rows: MealAnswer[]; days?: string[] }) {
  const list = days ? days.map((d) => ({ d, a: rows.find((r) => r.local_date === d) ?? null })) : rows.map((a) => ({ d: a.local_date, a }))
  return (
    <ul className="mans" role="list">
      {list.map(({ d, a }) => (
        <li key={d}>
          <span className="mans-d">{day(d)}</span>
          {a ? (
            <>
              <span className={`sbadge ${a.adhered ? 'reviewed' : 'skip'}`}>{answerText(a)}</span>
              <span className="small muted">{DAY_LABEL[a.day_type]} · {mealCount(a.meals.length)}, {planTotals(a.meals).kcal.toLocaleString('en-GB')} kcal{a.meals_kept ? '' : ' · answered for the whole day'}</span>
              {a.meals_kept ? <span className="mans-m">{a.meals_kept.map((k, i) => <span key={i} className={k ? undefined : 'no'}>Meal {i + 1} <b>{k ? 'Yes' : 'No'}</b></span>)}</span> : null}
              {a.comment ? <p>{a.comment}</p> : null}
            </>
          ) : <span className="small muted">No answer</span>}
        </li>
      ))}
    </ul>
  )
}
