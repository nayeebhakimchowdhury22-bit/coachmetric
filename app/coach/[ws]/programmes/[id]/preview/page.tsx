import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { AssignPanel } from '@/components/programmes/AssignPanel'
import { PlanPreview } from '@/components/programmes/PlanPreview'
import { DuplicateButton } from '../../DuplicateButton'
import { LIBRARY, slugOf, templateByKey } from '@/lib/app/library'
import { assignableClients } from '@/lib/app/template-data'
import { loadVersion } from '@/lib/app/plan-data'
import { addDays, weekStart } from '@/lib/domain/dates'

export const dynamic = 'force-dynamic'

// One of the coach's own programmes, to read and assign. Shows the live version, or the draft if nothing is live.
export default async function PreviewProgramme({ params, searchParams }: { params: Promise<{ ws: string; id: string }>; searchParams: Promise<{ week?: string }> }) {
  const { ws, id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const { week: asked } = await searchParams
  const { supabase, today } = await loadCoach(ws)
  const { data: p } = await supabase.from('programmes').select('id, name, archived_at, programme_versions(id, version, published_at)').eq('workspace_id', ws).eq('id', id).maybeSingle()
  if (!p) notFound()
  const versions = [...p.programme_versions].sort((a, b) => b.version - a.version)
  const live = versions.find((v) => v.published_at) ?? null
  const show = live ?? versions[0]
  if (!show) notFound()
  const [v, clients] = await Promise.all([loadVersion(supabase, show.id), assignableClients(supabase, ws, today)])
  const ids = [...new Set(v.sessions.flatMap((s) => s.exercises.map((e) => e.exercise_id)))]
  const { data: ex } = ids.length ? await supabase.from('exercises').select('id, name, muscle_group').in('id', ids) : { data: [] }
  const by = new Map((ex ?? []).map((x) => [x.id as string, x]))
  const weeks = v.info.weeks
  const week = Math.min(weeks ?? 1, Math.max(1, Math.trunc(Number(asked)) || 1))
  const mon = weekStart(today)
  const from = templateByKey(v.info.template_key)
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/programmes`, label: 'Programmes' }} title={p.name}
        badge={live ? null : <span className="sbadge draft">Draft</span>}
        sub={<>{weeks ? `${weeks} weeks` : `${v.sessions.length} ${v.sessions.length === 1 ? 'session' : 'sessions'}`}{live ? ` · version ${live.version}` : ''}{from ? <> · {v.info.customised ? 'Customised from' : 'From'} <Link href={`/coach/${ws}/programmes/templates/${slugOf(from)}`}>{from.name}</Link></> : null}</>}
        actions={<><DuplicateButton ws={ws} programmeId={p.id} name={p.name} /><Link className="btn secondary" href={`/coach/${ws}/programmes/${p.id}`}>Edit</Link></>} />
      <div className="pv">
        <div className="pv-main">
          <PlanPreview base={`/coach/${ws}/programmes/${p.id}/preview`} sessions={v.sessions} plan={v.plan} week={week} phases={LIBRARY.conventions.phases}
            info={(x) => ({ name: by.get(x)?.name ?? 'Exercise', muscle: by.get(x)?.muscle_group ?? null, href: `/coach/${ws}/exercises/${x}` })} />
        </div>
        <aside className="pv-side">
          <section className="card" aria-labelledby="pv-as"><h2 id="pv-as">Assign to a client</h2>
            {live && !p.archived_at ? (
              <>
                <p className="small muted">{weeks ? 'Every session goes on their calendar from the start date.' : 'They get version ' + live.version + ' and keep it until you assign another.'}</p>
                <AssignPanel ws={ws} what={{ version: live.id }} clients={clients} start={weeks && mon !== today ? addDays(mon, 7) : today} scheduled={!!weeks} />
              </>
            ) : <p className="small muted">{p.archived_at ? 'This programme is archived.' : <>This is a draft. <Link href={`/coach/${ws}/programmes/${p.id}`}>Open it in the builder</Link> and publish it to assign it.</>}</p>}
          </section>
          {v.info.progression ? <section className="card pv-notes" aria-labelledby="pv-pr"><h2 id="pv-pr">Progression</h2><p>{v.info.progression}</p></section> : null}
        </aside>
      </div>
    </>
  )
}
