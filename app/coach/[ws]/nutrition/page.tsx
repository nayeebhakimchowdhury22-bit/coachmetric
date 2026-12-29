import Link from 'next/link'
import '@/app/nutrition.css'
import { loadCoach } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { paged } from '@/lib/app/paged'
import { mealCount, mealTally, planTotals, type DayType, type PlanMeal } from '@/lib/app/meal-plan'
import { fmt, intakeDays, intakeSummary } from '@/lib/app/nutrition'
import { NutritionSwitch } from '@/components/NutritionSwitch'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { initials } from '@/components/clients/bits'
import { Icon } from '@/components/Icon'

export const dynamic = 'force-dynamic'

// Nutrition Planning: every client, what meals they have for each kind of day, and how the last week went.
export default async function NutritionPlanning({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ q?: string }> }) {
  const { ws } = await params
  const q = ((await searchParams).q ?? '').slice(0, 80).trim()
  const { supabase, today, workspace } = await loadCoach(ws)
  const onOff = <section className="card nswitchcard"><NutritionSwitch ws={ws} initial={workspace.nutrition_on} /></section>
  if (!workspace.nutrition_on) return (
    <>
      <PageHeader title="Nutrition Planning" sub="Nutrition is switched off, so your clients don’t see meals, food logging or MyFitnessPal." />
      {onOff}
    </>
  )
  const weekAgo = addDays(today, -6)
  type Food = Parameters<typeof intakeDays>[0][number] & { client_id: string }
  const [clients, plans, answers, logged, imported] = await Promise.all([
    paged<{ id: string; display_name: string }>((a, b) => supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).is('archived_at', null).order('display_name').order('id').range(a, b)),
    paged<{ client_id: string; day_type: DayType; meals: PlanMeal[] }>((a, b) => supabase.from('meal_plans').select('client_id, day_type, meals').eq('workspace_id', ws).is('ends_on', null).order('id').range(a, b)),
    paged<{ client_id: string; adhered: boolean; meals_kept: boolean[] | null }>((a, b) => supabase.from('meal_adherence').select('client_id, adhered, meals_kept').eq('workspace_id', ws).gte('local_date', addDays(today, -6)).order('client_id').order('local_date').range(a, b)),
    paged<Food>((a, b) => supabase.from('meals').select('client_id, local_date, kcal, protein_g, carbs_g, fat_g').eq('workspace_id', ws).gte('local_date', weekAgo).lte('local_date', today).order('id').range(a, b)),
    paged<Food>((a, b) => supabase.from('nutrition_imports').select('client_id, local_date, kcal, protein_g, carbs_g, fat_g').eq('workspace_id', ws).gte('local_date', weekAgo).lte('local_date', today).order('client_id').order('local_date').order('meal').range(a, b)),
  ])
  const meals = new Map(plans.map((p) => [`${p.client_id}:${p.day_type}`, p.meals]))
  const week = new Map<string, typeof answers>()
  for (const a of answers) week.set(a.client_id, [...(week.get(a.client_id) ?? []), a])
  const group = (rows: Food[]) => { const m = new Map<string, Food[]>(); for (const r of rows) { const l = m.get(r.client_id); if (l) l.push(r); else m.set(r.client_id, [r]) } return m }
  const own = group(logged), mfp = group(imported), last7 = Array.from({ length: 7 }, (_, i) => addDays(weekAgo, i))
  const eaten = (id: string) => { const s = intakeSummary(intakeDays(own.get(id) ?? [], mfp.get(id) ?? []), [], last7); return s.avg.kcal === null ? null : `${fmt(s.avg.kcal)} kcal${s.avg.protein_g === null ? '' : ` · P ${fmt(s.avg.protein_g)} g`}` }
  const planned = new Set(plans.map((p) => p.client_id))
  const shown = clients.filter((c) => c.display_name.toLowerCase().includes(q.toLowerCase()))
  const Plan = ({ id, type }: { id: string; type: DayType }) => {
    const m = meals.get(`${id}:${type}`)
    return m ? <>{mealCount(m.length)} <span className="muted">· {planTotals(m).kcal.toLocaleString('en-GB')} kcal</span></> : <span className="muted">Not set</span>
  }
  return (
    <>
      <PageHeader title="Nutrition Planning" sub="Set each client’s meals for training and non-training days. They say each day whether they stuck to each one." />
      {onOff}
      {!clients.length ? (
        <section className="card"><EmptyState icon="utensils" title="No clients yet" action={<Link className="btn" href={`/coach/${ws}/invite`}><Icon name="userPlus" size={15} /> Invite a client</Link>}>
          <p>Once a client joins, you can plan their meals here.</p></EmptyState></section>
      ) : (
        <section className="card panel" aria-labelledby="npl-h">
          <div className="panelbar"><h2 id="npl-h">Clients</h2><span className="small muted">{[...clients].filter((c) => planned.has(c.id)).length} of {clients.length} with a meal plan</span></div>
          <form className="nplfind" role="search">
            <label className="sr" htmlFor="npl-q">Find a client</label>
            <input id="npl-q" type="search" name="q" defaultValue={q} placeholder="Find a client" />
            <button className="btn secondary" type="submit">Search</button>
          </form>
          {!shown.length ? <p className="panelempty">No clients match “{q}”. <Link className="link" href={`/coach/${ws}/nutrition`}>Show everyone</Link></p> : (
            <ul className="npl" role="list">
              {shown.map((c) => {
                const w = week.get(c.id)
                return (
                  <li key={c.id}>
                    <Link href={`/coach/${ws}/nutrition/${c.id}`}>
                      <span className="avatar" aria-hidden="true">{initials(c.display_name)}</span>
                      <strong>{c.display_name}</strong>
                      <span className="nplc"><span className="npll">Training day</span><span><Plan id={c.id} type="training" /></span></span>
                      <span className="nplc"><span className="npll">Non-training day</span><span><Plan id={c.id} type="rest" /></span></span>
                      <span className="nplc"><span className="npll">Stuck to it, 7 days</span><span>{w ? mealTally(w).text : <span className="muted">No answers</span>}</span></span>
                      <span className="nplc"><span className="npll">Average a day, 7 days</span><span>{eaten(c.id) ?? <span className="muted">No food logged</span>}</span></span>
                      <Icon name="chevron" size={16} />
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
    </>
  )
}
