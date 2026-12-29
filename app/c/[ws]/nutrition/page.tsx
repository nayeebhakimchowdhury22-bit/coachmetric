import Link from 'next/link'
import { redirect } from 'next/navigation'
import { loadMyClient, isoDate } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { Icon } from '@/components/Icon'
import { MealPlanCard } from '@/components/client/MealAnswer'
import { loadImportState } from '@/lib/app/intake-days'
import { MfpImport } from '@/components/MfpImport'
import { loadMealDays } from '@/lib/app/meal-plan-data'
import { MealLog } from '@/components/client/MealLog'
import { MEAL_COLS, MACROS, byTime, dayTotals, fmt, missingText, type Meal } from '@/lib/app/nutrition'

export const dynamic = 'force-dynamic'

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

// One day of eating: the day's calories, protein, carbs and fat as plain totals, then the meals in the order they
// were eaten, each with its photo, note and the coach's feedback. Clients never see a comparison with the targets.
export default async function Nutrition({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ date?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase, today, client, workspace } = await loadMyClient(ws)
  if (!workspace.nutrition_on) redirect(`/c/${ws}`)
  const earliest = addDays(today, -30)
  const date = sp.date && isoDate.safeParse(sp.date).success && sp.date <= today && sp.date >= addDays(today, -365) ? sp.date : today
  const [{ data: rows, error }, [planDay], { data: mfpRows }, imported] = await Promise.all([
    supabase.from('meals').select(MEAL_COLS).eq('client_id', client.id).eq('local_date', date).order('eaten_at'),
    loadMealDays(supabase, ws, client.id, [date]),
    supabase.from('nutrition_imports').select('meal, kcal, protein_g, carbs_g, fat_g').eq('client_id', client.id).eq('local_date', date).order('meal'),
    loadImportState(supabase, client.id),
  ])
  if (error) throw new Error('load_failed')
  const meals = byTime(((rows ?? []) as unknown as Meal[]).map((m) => ({ ...m, kcal: m.kcal === null ? null : Number(m.kcal), protein_g: m.protein_g === null ? null : Number(m.protein_g), carbs_g: m.carbs_g === null ? null : Number(m.carbs_g), fat_g: m.fat_g === null ? null : Number(m.fat_g) })))
  // Food from MyFitnessPal for this day stands in for meals logged here, so nothing is counted twice.
  const mfp = (mfpRows ?? []).map((m) => ({ meal: m.meal as string, kcal: num(m.kcal), protein_g: num(m.protein_g), carbs_g: num(m.carbs_g), fat_g: num(m.fat_g) }))
  const t = dayTotals(mfp.length ? mfp : meals, null)
  const isToday = date === today
  const canLog = !client.archived_at && date >= earliest
  const kcalMissing = missingText(t.kcal, 'calories')

  return (
    <div className="nutr">
      <header className="hdate">
        <div className="hdate-row">
          <div>
            <p className="cdate">{isToday ? long(date) : 'Nutrition'}</p>
            <h1>{isToday ? 'Nutrition' : long(date)}</h1>
          </div>
          <nav className="hdate-step" aria-label="Change day">
            <Link className="iconbtn" href={`/c/${ws}/nutrition?date=${addDays(date, -1)}`} aria-label="Previous day"><Icon name="arrowLeft" size={18} /></Link>
            {date < today ? <Link className="iconbtn" href={date === addDays(today, -1) ? `/c/${ws}/nutrition` : `/c/${ws}/nutrition?date=${addDays(date, 1)}`} aria-label="Next day"><Icon name="arrowRight" size={18} /></Link> : null}
          </nav>
        </div>
      </header>

      <MealPlanCard key={date} ws={ws} date={date} day={planDay!} readOnly={!canLog} />

      <section className="nsum" aria-labelledby="nsum-h">
        <h2 id="nsum-h">{isToday ? 'Logged today' : 'Logged on this day'}</h2>
        <div className="nkcal">
          <span className="nlabel">Calories</span>
          {t.kcal.sum === null
            ? <strong className="nbig none">{t.meals ? 'No calories logged' : 'Nothing logged yet'}</strong>
            : <strong className="nbig">{fmt(t.kcal.sum)}<small> kcal</small></strong>}
          {kcalMissing ? <p className="nsub">{kcalMissing}</p> : null}
        </div>
        <ul className="nmacros">
          {MACROS.map((m) => {
            const x = t[m.key]
            return (
              <li key={m.key}>
                <span className="nlabel">{m.label}</span>
                <span className="nval">{x.sum === null ? <span className="muted">Not logged</span> : <>{fmt(x.sum)}<small> g</small></>}</span>
              </li>
            )
          })}
        </ul>
      </section>

      {mfp.length ? (
        <section className="card mfpday" aria-labelledby="mfp-h">
          <h2 id="mfp-h">From MyFitnessPal</h2>
          <ul>{mfp.map((m) => <li key={m.meal}><strong>{m.meal}</strong> <span className="muted">{[m.kcal !== null ? `${fmt(m.kcal)} kcal` : null, ...MACROS.map((x) => (m[x.key] !== null ? `${x.label} ${fmt(m[x.key]!)} g` : null))].filter(Boolean).join(' · ') || 'no numbers'}</span></li>)}</ul>
          {meals.length ? <p className="small muted">This day’s total uses MyFitnessPal only, so the meals below aren’t counted twice.</p> : null}
        </section>
      ) : null}

      <MealLog ws={ws} date={date} meals={meals} canLog={canLog} isToday={isToday} />
      {!canLog && !client.archived_at ? <p className="small muted">Meals can be added and changed for today and the 30 days before.</p> : null}

      <section className="card" aria-labelledby="mfpadd-h">
        <h2 id="mfpadd-h" style={{ marginTop: 0 }}>MyFitnessPal</h2>
        <MfpImport ws={ws} client={null} today={today} last={imported} readOnly={!!client.archived_at} />
      </section>
    </div>
  )
}
