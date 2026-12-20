import { addDays } from '@/lib/domain/dates'
import { MEAL_COLS, byTime, dayTotals, fmt, hhmm, missingText, type Meal, type Targets } from '@/lib/app/nutrition'
import { TargetsForm, MealFeedback } from '@/components/coach/NutritionCoach'
import { dayLabel, type Ctx } from './ctx'

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))

// The client's eating over the last 14 days, newest first, with daily totals against the targets and a feedback
// box on every meal. Targets are set here, from today.
export async function NutritionTab({ supabase, ws, id, client, today }: Ctx) {
  const from = addDays(today, -13)
  const [{ data: rows }, { data: tg }] = await Promise.all([
    supabase.from('meals').select(MEAL_COLS).eq('client_id', id).gte('local_date', from).order('local_date', { ascending: false }).order('eaten_at'),
    supabase.from('nutrition_targets').select('kcal, protein_g, carbs_g, fat_g').eq('client_id', id).is('ends_on', null).maybeSingle(),
  ])
  const meals = ((rows ?? []) as unknown as Meal[]).map((m) => ({ ...m, kcal: n(m.kcal), protein_g: n(m.protein_g), carbs_g: n(m.carbs_g), fat_g: n(m.fat_g) }))
  const targets: Targets | null = tg ? { kcal: tg.kcal, protein_g: n(tg.protein_g), carbs_g: n(tg.carbs_g), fat_g: n(tg.fat_g) } : null
  const days = [...new Set(meals.map((m) => m.local_date))]
  const logged = days.length
  return (
    <div className="tabgrid">
      <section className="card panel">
        <div className="panelbar"><h2>Meals, last 14 days</h2><span className="small muted">{logged ? `${logged} of 14 days logged` : ''}</span></div>
        {!meals.length ? <p className="panelempty">No meals logged in the last 14 days. Days without meals are shown as not logged, never as zero.</p> : (
          <div className="ncoach">
            {days.map((d) => {
              const dm = byTime(meals.filter((m) => m.local_date === d))
              const t = dayTotals(dm, targets)
              const miss = missingText(t.kcal, 'calories')
              return (
                <section key={d} className="nday" aria-label={dayLabel(d)}>
                  <header>
                    <h3>{d === today ? 'Today' : dayLabel(d)}</h3>
                    <span className="small">{t.kcal.sum === null ? <span className="muted">No calories logged</span> : <><b>{fmt(t.kcal.sum)}</b>{t.kcal.target ? ` / ${fmt(t.kcal.target)}` : ''} kcal</>}
                      {t.protein_g.sum !== null ? <> · P <b>{fmt(t.protein_g.sum)}</b>{t.protein_g.target ? ` / ${fmt(t.protein_g.target)}` : ''} g</> : null}
                      {miss ? <span className="muted"> · {miss}</span> : null}</span>
                  </header>
                  <ol>
                    {dm.map((m) => (
                      <li key={m.id} className="ncmeal">
                        <span className="mtime">{hhmm(m.eaten_at)}</span>
                        <div>
                          <strong>{m.name}</strong>
                          <span className="small muted"> {m.kcal !== null ? `${fmt(m.kcal)} kcal` : 'no calories'}{m.protein_g !== null ? ` · P ${fmt(m.protein_g)} g` : ''}{m.carbs_g !== null ? ` · C ${fmt(m.carbs_g)} g` : ''}{m.fat_g !== null ? ` · F ${fmt(m.fat_g)} g` : ''}</span>
                          {m.note ? <p className="small mnote">“{m.note}”</p> : null}
                          <MealFeedback ws={ws} client={id} meal={m.id} note={m.coach_note} />
                        </div>
                        {m.has_photo ? (
                          <a className="mphoto" href={`/meal-photo/${ws}/${m.id}`} target="_blank" rel="noopener">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/meal-photo/${ws}/${m.id}?s=thumb`} alt={`Photo of ${m.name}`} loading="lazy" />
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                </section>
              )
            })}
          </div>
        )}
      </section>
      <section className="card panel">
        <div className="panelbar"><h2>Daily targets</h2><span className="small muted">{targets ? 'Current' : 'None set'}</span></div>
        <TargetsForm ws={ws} client={id} today={today} current={targets} readOnly={!!client.archived_at} />
      </section>
    </div>
  )
}
