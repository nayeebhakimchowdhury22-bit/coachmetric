import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import '@/app/nutrition.css'
import { loadCoach, uuid } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { ANSWER_COLS, mealTally, type DayType, type MealAnswer, type PlanMeal } from '@/lib/app/meal-plan'
import { PageHeader } from '@/components/PageHeader'
import { MealPlanEditor } from '@/components/coach/MealPlanEditor'
import { MealAnswers } from '@/components/coach/MealAnswers'
import { Icon } from '@/components/Icon'

export const dynamic = 'force-dynamic'

// One client's meals: Meal 1, Meal 2, … for training days and for non-training days, then their recent answers.
export default async function ClientMealPlan({ params }: { params: Promise<{ ws: string; client: string }> }) {
  const { ws, client: id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const { supabase, today, workspace } = await loadCoach(ws)
  if (!workspace.nutrition_on) redirect(`/coach/${ws}/nutrition`)
  const [{ data: client }, plans, answers] = await Promise.all([
    supabase.from('client_profiles').select('id, display_name, archived_at').eq('workspace_id', ws).eq('id', id).maybeSingle(),
    supabase.from('meal_plans').select('day_type, meals').eq('client_id', id).is('ends_on', null),
    supabase.from('meal_adherence').select(ANSWER_COLS).eq('client_id', id).gte('local_date', addDays(today, -13)).order('local_date', { ascending: false }),
  ])
  if (!client) notFound()
  if (plans.error || answers.error) throw new Error('load_failed')
  const of = (t: DayType) => ((plans.data ?? []) as { day_type: DayType; meals: PlanMeal[] }[]).find((p) => p.day_type === t)?.meals ?? []
  const rows = (answers.data ?? []) as unknown as MealAnswer[]
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/nutrition`, label: 'Nutrition Planning' }} title={client.display_name}
        sub="What they eat on training days and on non-training days. Changes apply from today."
        actions={<Link className="btn secondary" href={`/coach/${ws}/clients/${id}?tab=nutrition`}><Icon name="users" size={15} /> Food log and targets</Link>} />
      {client.archived_at ? <p className="card notice">This client is archived, so their meals can’t be changed.</p> : null}
      <MealPlanEditor ws={ws} client={id} training={of('training')} rest={of('rest')} readOnly={!!client.archived_at} />
      <section className="card panel" aria-labelledby="mpa-h">
        <div className="panelbar"><h2 id="mpa-h">Did they stick to it?</h2><span className="small muted">{rows.length ? `${mealTally(rows).text}, last 14 days` : 'Last 14 days'}</span></div>
        {rows.length ? <MealAnswers rows={rows} /> : <p className="panelempty">No answers yet. Once meals are set, {client.display_name} is asked every day in their daily log.</p>}
      </section>
    </>
  )
}
