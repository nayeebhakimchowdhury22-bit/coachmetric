import { loadCoach } from '@/lib/app/context'
import { toQuestions, kindLabel } from '@/lib/app/forms'
import { FormBuilder } from './FormBuilder'

export const dynamic = 'force-dynamic'

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export default async function Forms({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const [active, mine] = await Promise.all([
    supabase.rpc('active_checkin_form', { ws }),
    supabase.from('questionnaires').select('id, name, version, status, published_at').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(50),
  ])
  if (mine.error) throw new Error('load_failed')
  const draft = mine.data?.find((f) => f.status === 'draft')
  const live = mine.data?.find((f) => f.status === 'published')
  const source = draft?.id ?? (active.data as string)
  const [qs, os, used] = await Promise.all([
    supabase.from('questionnaire_questions').select('key, prompt, position, kind, required, min_value, max_value, unit').eq('questionnaire_id', source),
    supabase.from('questionnaire_options').select('question_key, key, label, position').eq('questionnaire_id', source),
    live ? supabase.from('weekly_checkins').select('id', { count: 'exact', head: true }).eq('questionnaire_id', live.id) : Promise.resolve({ count: 0 }),
  ])
  const questions = toQuestions(qs.data ?? [], os.data ?? [])
  const history = (mine.data ?? []).filter((f) => f.status !== 'draft')

  return (
    <>
      <h1>Check-in form</h1>
      <p className="muted" style={{ marginTop: -6 }}>
        Choose what your clients answer each week. Changes go live when you publish, and past check-ins keep the questions they were answered with.
      </p>
      <div className="formstatus">
        <div className="card mini"><span className="small muted">Live now</span><strong>{live ? `${live.name} · v${live.version}` : 'CoachMetric standard form'}</strong>
          <span className="small muted">{live ? `Published ${when(live.published_at!)} · ${used.count ?? 0} check-ins` : 'Used until you publish your own'}</span></div>
        <div className="card mini"><span className="small muted">Draft</span><strong>{draft ? 'Unpublished changes' : 'None'}</strong>
          <span className="small muted">{draft ? 'Only you can see this' : 'Edit below to start one'}</span></div>
        <div className="card mini"><span className="small muted">Questions</span><strong>{questions.length}</strong>
          <span className="small muted">{[...new Set(questions.map((q) => kindLabel(q.kind)))].join(', ')}</span></div>
      </div>
      <FormBuilder key={source} ws={ws} initialName={draft?.name ?? live?.name ?? 'Weekly check-in'} initial={questions} hasDraft={!!draft} liveVersion={live?.version ?? null} />
      {history.length ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Versions</h2>
          <ul className="list">{history.map((f) => (
            <li key={f.id}><span>v{f.version} · {f.name}</span><span className={`pill ${f.status === 'published' ? '' : 'grey'}`}>{f.status === 'published' ? 'Live' : `Retired`}</span></li>
          ))}</ul>
        </section>
      ) : null}
    </>
  )
}
