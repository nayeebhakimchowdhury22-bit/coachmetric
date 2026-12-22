import { notFound } from 'next/navigation'
import { loadCoach } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { AssignPanel } from '@/components/programmes/AssignPanel'
import { CopyTemplateButton } from '@/components/programmes/CopyTemplateButton'
import { PlanPreview } from '@/components/programmes/PlanPreview'
import { LIBRARY, sourceOf, templateBySlug, templateProgramme } from '@/lib/app/library'
import { assignableClients, templateExercises } from '@/lib/app/template-data'
import { addDays, weekStart } from '@/lib/domain/dates'

export const dynamic = 'force-dynamic'

const span = (r: number[]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`)

export default async function Template({ params, searchParams }: { params: Promise<{ ws: string; slug: string }>; searchParams: Promise<{ week?: string }> }) {
  const { ws, slug } = await params
  const t = templateBySlug(slug)
  if (!t) notFound()
  const { week: asked } = await searchParams
  const { supabase, today } = await loadCoach(ws)
  const [have, clients] = await Promise.all([templateExercises(supabase, t), assignableClients(supabase, ws, today)])
  const p = templateProgramme(t, (id) => id) // keeps catalogue ids: the preview works even before an exercise is loaded
  const week = Math.min(t.weeks, Math.max(1, Math.trunc(Number(asked)) || 1))
  const mon = weekStart(today)
  const c = LIBRARY.conventions
  const src = sourceOf(t)
  const check = Object.keys(LIBRARY.exercise_index).filter((id) => have.has(id) && LIBRARY.exercise_index[id]!.review !== 'Standard review').map((id) => LIBRARY.exercise_index[id]!.name)
  return (
    <>
      <PageHeader crumbs={[{ href: `/coach/${ws}/programmes`, label: 'Programmes' }, { href: `/coach/${ws}/programmes/templates`, label: 'Templates' }]}
        title={t.name} sub={t.for_whom} actions={<CopyTemplateButton ws={ws} slug={slug} name={t.name} />} />
      <div className="pv">
        <div className="pv-main">
          <dl className="card pv-facts">
            <div><dt>Goal</dt><dd>{t.goal}</dd></div>
            <div><dt>Level</dt><dd>{t.level}</dd></div>
            <div><dt>Length</dt><dd>{t.weeks} weeks</dd></div>
            <div><dt>Days a week</dt><dd>{t.days_per_week}</dd></div>
            <div><dt>Each session</dt><dd>{span(t.estimated_minutes)} min</dd></div>
            <div><dt>Working sets a week</dt><dd>{span(t.working_sets_range)}</dd></div>
          </dl>
          <PlanPreview base={`/coach/${ws}/programmes/templates/${slug}`} sessions={p.sessions} plan={p.plan} week={week} phases={c.phases}
            info={(id) => { const x = have.get(id); return { name: x?.name ?? LIBRARY.exercise_index[id]?.name ?? 'Exercise', muscle: x?.muscle_group ?? null, href: x ? `/coach/${ws}/exercises/${x.id}` : null } }} />
        </div>
        <aside className="pv-side">
          <section className="card" aria-labelledby="pv-as"><h2 id="pv-as">Assign to a client</h2>
            <p className="small muted">Every session goes on their calendar from the start date.</p>
            <AssignPanel ws={ws} what={{ template: slug }} clients={clients} start={mon === today ? today : addDays(mon, 7)} scheduled />
          </section>
          <section className="card pv-notes" aria-labelledby="pv-cn"><h2 id="pv-cn">Coaching notes</h2>
            <p>{t.coach_brief}</p>
            <h3>Kit</h3><p>{t.kit}.</p>
            <h3>Progression</h3><p>{c.progression}</p>
            <h3>Effort</h3><p>{c.effort}</p>
            <h3>Warm-up</h3><p>{c.warm_up}</p>
            <h3>When to adjust</h3><p>{c.adjustment}</p>
            {check.length ? <><h3>Check the variation</h3><p>Look at the demonstration for {check.join(', ')} before assigning.</p></> : null}
            <p className="small muted">For generally healthy adults. Review it for your client before assigning.{src ? <> Structure informed by <a href={src.url} target="_blank" rel="noopener noreferrer">{src.title}</a>; the exercises and numbers are CoachMetric&apos;s own.</> : null}</p>
          </section>
        </aside>
      </div>
    </>
  )
}
