import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { toQuestions, kindLabel } from '@/lib/app/forms'
import { FormBuilder } from './FormBuilder'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const COPY = {
  checkin: {
    intro: 'Choose what your clients answer each week. Changes go live when you publish, and past check-ins keep the questions they were answered with.',
    standard: 'CoachMetric standard form', used: 'check-ins', fallback: 'Weekly check-in',
  },
  intake: {
    intro: 'The starting questions a new client answers once, after joining and before their first check-in. You see their answers on their profile.',
    standard: 'CoachMetric starter questions', used: 'clients answered', fallback: 'Getting started',
  },
} as const

export default async function Forms({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ form?: string }> }) {
  const { ws } = await params
  const purpose = (await searchParams).form === 'intake' ? 'intake' : 'checkin'
  const copy = COPY[purpose]
  const { supabase } = await loadCoach(ws)
  const [active, mine] = await Promise.all([
    supabase.rpc(purpose === 'intake' ? 'active_intake_form' : 'active_checkin_form', { ws }),
    supabase.from('questionnaires').select('id, name, version, status, published_at').eq('workspace_id', ws).eq('purpose', purpose).order('created_at', { ascending: false }).limit(50),
  ])
  if (mine.error) throw new Error('load_failed')
  const draft = mine.data?.find((f) => f.status === 'draft')
  const live = mine.data?.find((f) => f.status === 'published')
  const source = draft?.id ?? (active.data as string)
  const [qs, os, used] = await Promise.all([
    supabase.from('questionnaire_questions').select('key, prompt, position, kind, required, min_value, max_value, unit').eq('questionnaire_id', source),
    supabase.from('questionnaire_options').select('question_key, key, label, position').eq('questionnaire_id', source),
    live ? supabase.from(purpose === 'intake' ? 'intake_submissions' : 'weekly_checkins').select('id', { count: 'exact', head: true }).eq('questionnaire_id', live.id) : Promise.resolve({ count: 0 }),
  ])
  const questions = toQuestions(qs.data ?? [], os.data ?? [])
  const history = (mine.data ?? []).filter((f) => f.status !== 'draft')

  return (
    <>
      <PageHeader title="Forms" sub="The questions clients answer: once when they join, then every week." />
      <nav className="segtabs" aria-label="Which form">
        <Link href={`/coach/${ws}/forms`} aria-current={purpose === 'checkin' ? 'page' : undefined}>Weekly check-in</Link>
        <Link href={`/coach/${ws}/forms?form=intake`} aria-current={purpose === 'intake' ? 'page' : undefined}>New client intake</Link>
      </nav>
      <p className="muted">{copy.intro}</p>
      <div className="formstatus">
        <div className="card mini"><span className="small muted">Live now</span><strong>{live ? `${live.name} · v${live.version}` : copy.standard}</strong>
          <span className="small muted">{live ? `Published ${when(live.published_at!)} · ${used.count ?? 0} ${copy.used}` : 'Used until you publish your own'}</span></div>
        <div className="card mini"><span className="small muted">Draft</span><strong>{draft ? 'Unpublished changes' : 'None'}</strong>
          <span className="small muted">{draft ? 'Only you can see this' : 'Edit below to start one'}</span></div>
        <div className="card mini"><span className="small muted">Questions</span><strong>{questions.length}</strong>
          <span className="small muted">{[...new Set(questions.map((q) => kindLabel(q.kind)))].join(', ')}</span></div>
      </div>
      <FormBuilder key={purpose} ws={ws} purpose={purpose} initialName={draft?.name ?? live?.name ?? copy.fallback} initial={questions}
        hasDraft={!!draft} liveVersion={live?.version ?? null} />
      {history.length ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Versions</h2>
          <ul className="list">{history.map((f) => (
            <li key={f.id}><span>v{f.version} · {f.name}</span><span className={`pill ${f.status === 'published' ? '' : 'grey'}`}>{f.status === 'published' ? 'Live' : 'Retired'}</span></li>
          ))}</ul>
        </section>
      ) : null}
    </>
  )
}
