import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { formatMetric } from '@/lib/domain/units'
import { ReviewWorkspace } from './ReviewWorkspace'
import { toQuestions, formatAnswer } from '@/lib/app/forms'
import { weightFlag, answerChanges, signed, PACE_LABEL, MIN_DAYS_FOR_PACE, type Phase } from '@/lib/app/flags'
import { KG_PER_LB } from '@/lib/domain/units'
import { WeightTrend } from '@/components/WeightTrend'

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
  const [questions, options, templates, week, settings, actionTemplates, draft, actions, steps, earlier, weights, phaseRow, prior] = await Promise.all([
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
    supabase.from('metric_observations').select('local_date, value').eq('client_id', c.client_id).eq('metric_key', 'weight').order('local_date').limit(800),
    // The phase that covers this check-in's week, if any.
    supabase.from('client_phases').select('name, goal, starts_on, ends_on, planned_rate_pct, baseline_kg').eq('client_id', c.client_id)
      .lte('starts_on', addDays(c.week_start, 6)).or(`ends_on.is.null,ends_on.gte.${c.week_start}`).order('starts_on', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('weekly_checkins').select('id, week_start, questionnaire_id, checkin_answers(question_key, option_key, option_keys, num_value)')
      .eq('client_id', c.client_id).lt('week_start', c.week_start).order('week_start', { ascending: false }).limit(1).maybeSingle(),
  ])
  const [pq, po] = prior.data && prior.data.questionnaire_id !== c.questionnaire_id ? await Promise.all([
    supabase.from('questionnaire_questions').select('key, prompt, position, kind, required, min_value, max_value, unit').eq('questionnaire_id', prior.data.questionnaire_id),
    supabase.from('questionnaire_options').select('question_key, key, label, position').eq('questionnaire_id', prior.data.questionnaire_id),
  ]) : [null, null]
  const form = toQuestions(questions.data ?? [], options.data ?? [])
  const priorForm = pq ? toQuestions(pq.data ?? [], po?.data ?? []) : form
  const changes = prior.data ? answerChanges(form, c.checkin_answers, priorForm, prior.data.checkin_answers) : []
  const changeOf = (k: string) => changes.find((x) => x.key === k)
  const weightOn = !!settings.data?.enabled
  const days = (weights.data ?? []).map((r) => ({ date: r.local_date as string, kg: Number(r.value) }))
  const phase: Phase | null = phaseRow.data ? { ...phaseRow.data, goal: phaseRow.data.goal as Phase['goal'],
    planned_rate_pct: phaseRow.data.planned_rate_pct === null ? null : Number(phaseRow.data.planned_rate_pct),
    baseline_kg: phaseRow.data.baseline_kg === null ? null : Number(phaseRow.data.baseline_kg) } : null
  const wf = weightOn ? weightFlag(days, c.week_start, phase) : null
  const imperial = workspace.units === 'imperial'
  const wu = imperial ? 'lb' : 'kg'
  const wv = (kg: number) => (imperial ? kg / KG_PER_LB : kg)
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
          <section className="card" aria-labelledby="changed-h">
            <h2 id="changed-h" style={{ marginTop: 0 }}>What changed</h2>
            <p className="small muted" style={{ marginTop: 0 }}>Observations from their records, for you only. Nothing here is sent to the client.</p>
            {wf ? (
              wf.current.mean === null ? <p className="small">No weigh-ins this week.</p> : (
                <div className="flagblock">
                  <p style={{ margin: 0 }}><strong>Body weight</strong> averaged <strong>{wv(wf.current.mean).toFixed(1)} {wu}</strong> <span className="muted">({wf.current.days}/7 days)</span></p>
                  {wf.change_kg !== null ? (
                    <p style={{ margin: '4px 0 0' }}>{signed(wv(wf.change_kg), 1)} {wu} on the week before ({wv(wf.previous.mean!).toFixed(1)} {wu}, {wf.previous.days}/7 days){wf.rate_pct !== null ? <>, <strong>{signed(wf.rate_pct, 2)}%</strong></> : null}</p>
                  ) : <p className="small muted" style={{ margin: '4px 0 0' }}>No weigh-ins the week before, so there is no weekly change.</p>}
                  {phase ? (
                    <p style={{ margin: '4px 0 0' }}>Phase <strong>{phase.name}</strong>{wf.planned_pct !== null ? <>: planned {signed(wf.planned_pct, 2)}% a week</> : null}
                      {wf.since_phase_kg !== null ? <>; {signed(wv(wf.since_phase_kg), 1)} {wu} since it started ({wv(phase.baseline_kg!).toFixed(1)} {wu})</> : null}</p>
                  ) : <p className="small muted" style={{ margin: '4px 0 0' }}>No phase set. <Link href={`/coach/${ws}/clients/${c.client_id}`}>Set one</Link> to compare against a planned rate.</p>}
                  {wf.pace && phase ? <p style={{ margin: '8px 0 0' }}><span className={`pill ${wf.pace === 'on_plan' || wf.pace === 'slower' ? 'grey' : 'warn'}`}>{PACE_LABEL[wf.pace](phase.goal)}</span></p>
                    : wf.pace_reason && phase && phase.goal !== 'maintain' ? <p className="small muted" style={{ margin: '8px 0 0' }}>No pace comparison: {wf.pace_reason}</p> : null}
                </div>
              )
            ) : null}
            {changes.length ? (
              <ul className="changelist">
                {changes.filter((x) => x.status !== 'new').sort((a, b) => Number(a.status === 'same') - Number(b.status === 'same')).map((x) => (
                  <li key={x.key}>
                    <a href={`#a-${x.key}`}>{x.prompt}</a>{' '}
                    {x.status === 'same' ? <span className="muted">unchanged at {x.to}</span>
                      : <span>{x.from} → <strong>{x.to}</strong>{x.delta !== null ? <span className="muted"> ({x.status === 'down' ? 'down' : 'up'} {Math.abs(x.delta)})</span> : null}</span>}
                  </li>
                ))}
              </ul>
            ) : <p className="small muted">{prior.data ? 'No answers to compare.' : 'This is their first check-in, so there is nothing to compare yet.'}</p>}
            <p className="small muted" style={{ marginBottom: 0 }}>Pace needs at least {MIN_DAYS_FOR_PACE} weigh-ins in each week. Rates compare weekly averages: 100 × (this week − week before) ÷ week before.</p>
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Answers</h2>
            <table>
              {prior.data ? <thead><tr><th scope="col">Question</th><th scope="col">This week</th><th scope="col">Week before</th></tr></thead> : null}
              <tbody>{form.map((q) => {
                const ch = changeOf(q.key)
                return (
                  <tr key={q.key} id={`a-${q.key}`} tabIndex={-1} className="anchorrow">
                    <th scope="row">{q.prompt}</th>
                    <td>{formatAnswer(q, c.checkin_answers.find((a) => a.question_key === q.key))}</td>
                    {prior.data ? <td className="muted">{ch && ch.status !== 'new' ? ch.from : '–'}</td> : null}
                  </tr>
                )
              })}</tbody>
            </table>
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>That week's numbers</h2>
            {!rows.length ? <p className="empty">Nothing recorded that week.</p> : (
              <table><tbody>{rows.map((r) => (
                <tr key={r.metric_key}><th scope="row">{NAMES[r.metric_key]}</th><td className="num">{formatMetric(r.metric_key, r.mean === null ? null : Number(r.mean), workspace.units)} <span className="small muted">({r.days_recorded}/7 days)</span></td></tr>
              ))}</tbody></table>
            )}
          </section>
          {weightOn && days.length ? (
            <section className="card">
              <h2 style={{ marginTop: 0 }}>Weight trend</h2>
              <WeightTrend days={days} units={workspace.units} today={today} reviewWeek={c.week_start}
                phase={phase ? { name: phase.name, starts_on: phase.starts_on, ends_on: phase.ends_on } : null} />
            </section>
          ) : null}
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
