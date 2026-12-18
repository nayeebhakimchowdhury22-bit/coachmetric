import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { formatMetric } from '@/lib/domain/units'
import { ReviewWorkspace } from './ReviewWorkspace'
import { toQuestions, formatAnswer } from '@/lib/app/forms'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function Review({ params }: { params: Promise<{ ws: string; checkin: string }> }) {
  const { ws, checkin } = await params
  if (!uuid.safeParse(checkin).success) notFound()
  const { supabase, workspace, today } = await loadCoach(ws)
  const { data: c } = await supabase.from('weekly_checkins')
    .select('id, client_id, week_start, questionnaire_id, client_profiles(display_name), checkin_answers(question_key, option_key, option_keys, num_value), checkin_reviews(reviewed_at, checkin_review_items(position, body_snapshot))')
    .eq('workspace_id', ws).eq('id', checkin).maybeSingle()
  if (!c) notFound()
  const [questions, options, templates, week, settings, actionTemplates, draft, actions, steps, earlier] = await Promise.all([
    supabase.from('questionnaire_questions').select('key, prompt, position, kind, required, min_value, max_value, unit').eq('questionnaire_id', c.questionnaire_id).order('position'),
    supabase.from('questionnaire_options').select('question_key, key, label, position').eq('questionnaire_id', c.questionnaire_id),
    supabase.from('feedback_templates').select('id, grp, body').order('grp'),
    supabase.rpc('metric_weekly', { client: c.client_id, from_week: c.week_start, to_week: c.week_start }),
    supabase.from('client_metric_settings').select('enabled').eq('client_id', c.client_id).eq('metric_key', 'weight').maybeSingle(),
    supabase.from('action_templates').select('id, body').eq('active', true).order('position'),
    supabase.from('review_drafts').select('revision, template_ids, actions, steps_target, updated_at').eq('checkin_id', c.id).maybeSingle(),
    supabase.from('client_actions').select('id, body_snapshot, due_on, completed_at').eq('checkin_id', c.id).order('due_on'),
    supabase.from('client_targets').select('target').eq('client_id', c.client_id).eq('metric_key', 'steps').is('ends_on', null).maybeSingle(),
    // Actions from earlier reviews, so the coach can see what was asked last time.
    supabase.from('client_actions').select('id, body_snapshot, due_on, completed_at').eq('client_id', c.client_id).neq('checkin_id', c.id).order('due_on', { ascending: false }).limit(5),
  ])
  const form = toQuestions(questions.data ?? [], options.data ?? [])
  const review = Array.isArray(c.checkin_reviews) ? c.checkin_reviews[0] : c.checkin_reviews
  const name = (c.client_profiles as unknown as { display_name: string }).display_name
  const NAMES: Record<string, string> = { steps: 'Steps', sleep_hours: 'Sleep', energy: 'Energy', hunger: 'Hunger', weight: 'Body weight' }
  const rows = ((week.data ?? []) as { metric_key: string; days_recorded: number; mean: number | null }[])
    .filter((r) => r.days_recorded > 0 && (r.metric_key !== 'weight' || settings.data?.enabled))

  const due = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  const ActionList = ({ items }: { items: { id: string; body_snapshot: string; due_on: string; completed_at: string | null }[] }) => (
    <ul className="actlist">{items.map((a) => (
      <li key={a.id} className={a.completed_at ? 'done' : a.due_on < today ? 'late' : ''}>
        <span className="tick" aria-hidden="true" />
        <span>{a.body_snapshot}<br /><span className="small muted">Due {due(a.due_on)} · {a.completed_at ? 'Done' : a.due_on < today ? 'Overdue' : 'Open'}</span></span>
      </li>
    ))}</ul>
  )

  return (
    <>
      <p className="small"><Link href={`/coach/${ws}/clients/${c.client_id}`}>← {name}</Link></p>
      <div className="spread">
        <div>
          <h1 style={{ marginBottom: 4 }}>{name}</h1>
          <p style={{ marginTop: 0 }}>Check-in for the week of {label(c.week_start)} to {label(addDays(c.week_start, 6))}</p>
        </div>
        {review ? <span className="pill">Feedback sent</span> : draft.data ? <span className="pill warn">Draft in progress</span> : <span className="pill grey">Waiting for your reply</span>}
      </div>
      <div className="reviewgrid">
        <div>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Answers</h2>
            <table><tbody>{form.map((q) => <tr key={q.key}><th scope="row">{q.prompt}</th><td>{formatAnswer(q, c.checkin_answers.find((a) => a.question_key === q.key))}</td></tr>)}</tbody></table>
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>That week's numbers</h2>
            {!rows.length ? <p className="empty">Nothing recorded that week.</p> : (
              <table><tbody>{rows.map((r) => (
                <tr key={r.metric_key}><th scope="row">{NAMES[r.metric_key]}</th><td className="num">{formatMetric(r.metric_key, r.mean === null ? null : Number(r.mean), workspace.units)} <span className="small muted">({r.days_recorded}/7 days)</span></td></tr>
              ))}</tbody></table>
            )}
          </section>
          {earlier.data?.length ? (
            <section className="card">
              <h2 style={{ marginTop: 0 }}>Earlier actions</h2>
              <ActionList items={earlier.data} />
            </section>
          ) : null}
        </div>
        <div>
          {review ? (
            <section className="card notice">
              <h2 style={{ marginTop: 0 }}>Feedback sent</h2>
              <ul>{[...review.checkin_review_items].sort((a, b) => a.position - b.position).map((i) => <li key={i.position}>{i.body_snapshot}</li>)}</ul>
              {actions.data?.length ? <><h3>Actions</h3><ActionList items={actions.data} /></> : null}
            </section>
          ) : (
            <ReviewWorkspace ws={ws} checkinId={c.id} templates={templates.data ?? []} actionTemplates={actionTemplates.data ?? []}
              draft={draft.data as Parameters<typeof ReviewWorkspace>[0]['draft']} today={today}
              currentSteps={steps.data ? Number(steps.data.target) : null} />
          )}
        </div>
      </div>
    </>
  )
}
