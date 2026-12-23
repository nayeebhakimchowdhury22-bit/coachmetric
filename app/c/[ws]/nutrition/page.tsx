import Link from 'next/link'
import { loadMyClient, isoDate } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { Icon } from '@/components/Icon'
import { MealPlanCard } from '@/components/client/MealAnswer'
import { loadMealDays } from '@/lib/app/meal-plan-data'
import { MealLog } from '@/components/client/MealLog'
import { MEAL_COLS, MACROS, byTime, dayTotals, fmt, missingText, totalText, type Meal, type Targets } from '@/lib/app/nutrition'

export const dynamic = 'force-dynamic'

const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

// One day of eating: calories against the coach's target, then protein, carbs and fat, then the meals in the
// order they were eaten, each with its photo, note and the coach's feedback. Works with or without targets.
export default async function Nutrition({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ date?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase, today, client } = await loadMyClient(ws)
  const earliest = addDays(today, -30)
  const date = sp.date && isoDate.safeParse(sp.date).success && sp.date <= today && sp.date >= addDays(today, -365) ? sp.date : today
  const [{ data: rows, error }, { data: tg }, { data: week }, [planDay]] = await Promise.all([
    supabase.from('meals').select(MEAL_COLS).eq('client_id', client.id).eq('local_date', date).order('eaten_at'),
    supabase.from('nutrition_targets').select('kcal, protein_g, carbs_g, fat_g').eq('client_id', client.id).lte('starts_on', date)
      .or(`ends_on.is.null,ends_on.gte.${date}`).order('starts_on', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('meals').select('local_date, kcal').eq('client_id', client.id).gte('local_date', addDays(date, -6)).lte('local_date', date),
    loadMealDays(supabase, ws, client.id, [date]),
  ])
  if (error) throw new Error('load_failed')
  const meals = byTime(((rows ?? []) as unknown as Meal[]).map((m) => ({ ...m, kcal: m.kcal === null ? null : Number(m.kcal), protein_g: m.protein_g === null ? null : Number(m.protein_g), carbs_g: m.carbs_g === null ? null : Number(m.carbs_g), fat_g: m.fat_g === null ? null : Number(m.fat_g) })))
  const targets = (tg ? { kcal: tg.kcal, protein_g: tg.protein_g === null ? null : Number(tg.protein_g), carbs_g: tg.carbs_g === null ? null : Number(tg.carbs_g), fat_g: tg.fat_g === null ? null : Number(tg.fat_g) } : null) as Targets | null
  const t = dayTotals(meals, targets)
  const isToday = date === today
  const canLog = !client.archived_at && date >= earliest
  const kcalMissing = missingText(t.kcal, 'calories')
  // A seven-day strip of logged calories: days without any meal stay blank, not zero.
  const days = Array.from({ length: 7 }, (_, i) => addDays(date, i - 6)).map((d) => {
    const ms = (week ?? []).filter((r) => r.local_date === d)
    const vals = ms.map((r) => r.kcal).filter((v): v is number => v !== null)
    return { d, meals: ms.length, kcal: vals.length ? vals.reduce((a, b) => a + Number(b), 0) : null }
  })
  const maxK = Math.max((targets?.kcal ?? 0) * 1.15, ...days.map((x) => x.kcal ?? 0), 1)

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
        <h2 id="nsum-h" className="sr">Totals for {isToday ? 'today' : long(date)}</h2>
        <div className="nkcal">
          <span className="nlabel">Calories</span>
          {t.kcal.sum === null
            ? <strong className="nbig none">{t.meals ? 'No calories logged' : 'Nothing logged yet'}</strong>
            : <strong className="nbig">{fmt(t.kcal.sum)}<small>{t.kcal.target ? ` / ${fmt(t.kcal.target)} kcal` : ' kcal'}</small></strong>}
          {t.kcal.target && t.kcal.sum !== null ? (
            <>
              <div className="nbar" role="img" aria-label={`${totalText(t.kcal, 'kcal')}, ${Math.round((t.kcal.pct ?? 0) * 100)}% of target`}>
                <span style={{ width: `${Math.min(100, (t.kcal.pct ?? 0) * 100)}%` }} className={(t.kcal.pct ?? 0) > 1.05 ? 'over' : ''} />
              </div>
              <p className="nsub">{t.kcal.sum <= t.kcal.target ? `${fmt(t.kcal.target - t.kcal.sum)} kcal left` : `${fmt(t.kcal.sum - t.kcal.target)} kcal over`}{kcalMissing ? ` · ${kcalMissing}` : ''}</p>
            </>
          ) : <p className="nsub">{kcalMissing ?? (targets ? '' : 'Your coach hasn’t set daily targets. Log what you eat and they’ll see it.')}</p>}
        </div>
        <ul className="nmacros">
          {MACROS.map((m) => {
            const x = t[m.key]
            return (
              <li key={m.key}>
                <span className="nlabel">{m.label}</span>
                <span className="nval">{x.sum === null ? <span className="muted">Not logged</span> : <>{fmt(x.sum)}<small>{x.target ? ` / ${fmt(x.target)} g` : ' g'}</small></>}</span>
                {x.target ? <span className="nbar sm" aria-hidden="true"><span style={{ width: `${Math.min(100, (x.pct ?? 0) * 100)}%` }} /></span> : null}
              </li>
            )
          })}
        </ul>
      </section>

      <section className="nweek" aria-label="Calories, last 7 days">
        {days.map((x) => (
          <Link key={x.d} href={x.d === today ? `/c/${ws}/nutrition` : `/c/${ws}/nutrition?date=${x.d}`} aria-current={x.d === date ? 'date' : undefined}
            aria-label={`${long(x.d)}: ${x.meals ? `${x.meals} meal${x.meals === 1 ? '' : 's'}${x.kcal !== null ? `, ${fmt(x.kcal)} kcal` : ', no calories logged'}` : 'nothing logged'}`}>
            <span className="nwbar">{x.kcal !== null ? <span style={{ height: `${Math.max(4, (x.kcal / maxK) * 100)}%` }} /> : x.meals ? <i className="nodata" /> : null}
              {targets?.kcal ? <b style={{ bottom: `${(targets.kcal / maxK) * 100}%` }} /> : null}</span>
            <span className="nwday">{new Date(x.d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'narrow', timeZone: 'UTC' })}</span>
          </Link>
        ))}
      </section>

      <MealLog ws={ws} date={date} meals={meals} canLog={canLog} isToday={isToday} />
      {!canLog && !client.archived_at ? <p className="small muted">Meals can be added and changed for today and the 30 days before.</p> : null}
    </div>
  )
}
