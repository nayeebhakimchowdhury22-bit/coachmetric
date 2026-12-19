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
import { weekTraining, previousSets, setText, prescribed, type PlanSession, type Workout } from '@/lib/app/training'
import { PageHeader } from '@/components/PageHeader'
import { Icon } from '@/components/Icon'
import { statusOf } from '@/lib/app/queue'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function Review({ params }: { params: Promise<{ ws: string; checkin: string }> }) {
  const { ws, checkin } = await params
  if (!uuid.safeParse(checkin).success) notFound()
  const { supabase, workspace, today } = await loadCoach(ws)
  const { data: c } = await supabase.from('weekly_checkins')
    .select('id, client_id, week_start, submitted_at, questionnaire_id, client_profiles(display_name), checkin_answers(question_key, option_key, option_keys, num_value), checkin_reviews(reviewed_at, checkin_review_items(position, body_snapshot))')
    .eq('workspace_id', ws).eq('id', checkin).maybeSingle()
  if (!c) notFound()
  const [questions, options, templates, week, settings, actionTemplates, draft, actions, steps, earlier, weights, phaseRow, prior, assignment, workouts, queue] = await Promise.all([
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
    // The programme version that covered this week, with its sessions and prescriptions.
    supabase.from('programme_assignments').select('version_id, programme_versions(version, programmes(name), programme_sessions(id, name, position, session_exercises(position, exercise_id, sets, rep_low, rep_high, start_kg, load_unit, effort_kind, effort, rest_seconds, tempo, exercises(name, equipment))))')
      .eq('client_id', c.client_id).lte('starts_on', addDays(c.week_start, 6)).or(`ends_on.is.null,ends_on.gte.${c.week_start}`)
      .order('starts_on', { ascending: false }).limit(1).maybeSingle(),
    // Workouts up to the end of this week (for records and "last time"), newest first, bounded.
    supabase.from('workout_logs').select('id, session_id, local_date, started_at, completed_at, set_logs(exercise_id, set_number, kg, reps, warmup, substitute_for)')
      .eq('client_id', c.client_id).lte('local_date', addDays(c.week_start, 6)).order('local_date', { ascending: false }).limit(200),
    // Every check-in still waiting for a reply, oldest first, for previous / next.
    supabase.rpc('review_queue', { ws, max_rows: 50 }),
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
  type PV = { version: number; programmes: { name: string }; programme_sessions: { id: string; name: string; position: number;
    session_exercises: { position: number; exercise_id: string; sets: number; rep_low: number; rep_high: number; start_kg: number | null;
      load_unit: string; effort_kind: string | null; effort: number | null; rest_seconds: number | null; tempo: string | null; exercises: { name: string; equipment: string } }[] }[] }
  const pv = (assignment.data?.programme_versions ?? null) as unknown as PV | null
  const plan: PlanSession[] = (pv?.programme_sessions ?? []).map((ps) => ({ id: ps.id, name: ps.name, position: ps.position,
    exercises: [...ps.session_exercises].sort((a, b) => a.position - b.position).map((x) => ({ exercise_id: x.exercise_id, name: x.exercises.name,
      equipment: x.exercises.equipment, sets: x.sets, rep_low: x.rep_low, rep_high: x.rep_high, kg: x.start_kg === null ? null : Number(x.start_kg),
      load_unit: x.load_unit === 'lb' ? 'lb' as const : 'kg' as const, effort_kind: x.effort_kind === 'rpe' || x.effort_kind === 'rir' ? x.effort_kind : null,
      effort: x.effort === null ? null : Number(x.effort), rest_seconds: x.rest_seconds, tempo: x.tempo })) }))
  const history: Workout[] = (workouts.data ?? []).map((w) => ({ id: w.id, session_id: w.session_id, local_date: w.local_date, started_at: w.started_at,
    completed_at: w.completed_at, sets: w.set_logs.map((x) => ({ ...x, kg: Number(x.kg) })) }))
  const training = weekTraining(c.week_start, plan, history)
  const exName = new Map(plan.flatMap((p) => p.exercises.map((x) => [x.exercise_id, x.name] as [string, string])))
  // Names for exercises logged outside the plan (a coach's alternative the client swapped in).
  const unnamed = [...new Set(history.flatMap((w) => w.sets.map((x) => x.exercise_id)))].filter((x) => !exName.has(x))
  if (unnamed.length) {
    const { data: more } = await supabase.from('exercises').select('id, name').in('id', unnamed.slice(0, 200))
    for (const e of more ?? []) exName.set(e.id, e.name)
  }
  const imperial = workspace.units === 'imperial'
  const wu = imperial ? 'lb' : 'kg'
  const wv = (kg: number) => (imperial ? kg / KG_PER_LB : kg)
  const review = Array.isArray(c.checkin_reviews) ? c.checkin_reviews[0] : c.checkin_reviews
  const name = (c.client_profiles as unknown as { display_name: string }).display_name
  const NAMES: Record<string, string> = { steps: 'Steps', sleep_hours: 'Sleep', energy: 'Energy', hunger: 'Hunger', weight: 'Body weight' }
  const rows = ((week.data ?? []) as { metric_key: string; days_recorded: number; mean: number | null }[])
    .filter((r) => r.days_recorded > 0 && (r.metric_key !== 'weight' || settings.data?.enabled))

  // Previous / next among check-ins still waiting for a reply (drafts included), oldest first.
  const waiting = ((queue.data ?? []) as { checkin_id: string; display_name: string }[])
  const at = waiting.findIndex((x) => x.checkin_id === c.id)
  const prev = at > 0 ? waiting[at - 1]! : null
  const next = at >= 0 ? waiting[at + 1] ?? null : waiting[0] ?? null
  const after = waiting.filter((x) => x.checkin_id !== c.id)
  const nextUp = at >= 0 ? (waiting[at + 1] ?? waiting[at - 1] ?? null) : after[0] ?? null
  const st = statusOf({ id: c.id, client_id: c.client_id, name, week_start: c.week_start, submitted_at: c.submitted_at,
    reviewed_at: review?.reviewed_at ?? null, acknowledged_at: null, draft_at: draft.data?.updated_at ?? null, actions_total: 0, actions_done: 0 }, new Date())
  const sentOn = new Date(c.submitted_at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: workspace.time_zone })

  // The week at a glance, from the same records as the sections below. Cards only appear when there is data.
  const changed = changes.filter((x) => x.status !== 'same' && x.status !== 'new').length
  const earlierDone = (earlier.data ?? []).filter((a) => a.completed_at).length
  const summary: { title: string; value: string; sub: string }[] = [
    ...(wf ? [wf.current.mean === null ? { title: 'Body weight', value: '–', sub: 'No weigh-ins this week' }
      : { title: 'Body weight', value: `${wv(wf.current.mean).toFixed(1)} ${wu}`,
        sub: wf.change_kg !== null ? `${signed(wv(wf.change_kg), 1)} ${wu} on the week before` : `${wf.current.days}/7 days weighed` }] : []),
    pv ? { title: 'Training', value: `${training.completed}/${training.planned}`, sub: 'planned sessions done' }
      : { title: 'Training', value: '–', sub: 'No programme that week' },
    prior.data ? { title: 'Answers', value: String(changed), sub: changed === 1 ? 'answer changed since last week' : 'answers changed since last week' }
      : { title: 'Answers', value: String(form.length), sub: 'First check-in, nothing to compare' },
    ...(earlier.data?.length ? [{ title: 'Earlier actions', value: `${earlierDone}/${earlier.data.length}`, sub: 'done from recent reviews' }] : []),
  ]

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
      <PageHeader back={{ href: `/coach/${ws}/checkins`, label: 'Check-ins' }} title={name}
        badge={<span className={`sbadge ${st}`}>{review ? 'Feedback sent' : draft.data ? 'Draft in progress' : st === 'overdue' ? 'Overdue' : 'Waiting for your reply'}</span>}
        sub={<>Check-in for the week of {label(c.week_start)} to {label(addDays(c.week_start, 6))}, sent {sentOn}.</>}
        actions={<>
          <Link className="btn secondary" href={`/coach/${ws}/clients/${c.client_id}`}><Icon name="users" size={18} /> Client profile</Link>
        </>}>
        <nav className="pager" aria-label="Waiting check-ins">
          {at >= 0 ? <span className="small muted">{at + 1} of {waiting.length} waiting for a reply</span>
            : <span className="small muted">{waiting.length ? `${waiting.length} waiting for a reply` : 'Nothing else is waiting for a reply'}</span>}
          <span className="pagerbtns">
            {prev ? <Link className="btn small secondary" href={`/coach/${ws}/review/${prev.checkin_id}`} rel="prev"><Icon name="arrowLeft" size={16} /> Previous<span className="sr">: {prev.display_name}</span></Link>
              : <span className="btn small secondary" aria-disabled="true"><Icon name="arrowLeft" size={16} /> Previous</span>}
            {next ? <Link className="btn small secondary" href={`/coach/${ws}/review/${next.checkin_id}`} rel="next">{at >= 0 ? 'Next' : 'First waiting'}<span className="sr">: {next.display_name}</span> <Icon name="arrowRight" size={16} /></Link>
              : <span className="btn small secondary" aria-disabled="true">Next <Icon name="arrowRight" size={16} /></span>}
          </span>
        </nav>
      </PageHeader>

      <div className="statgrid" style={{ '--n': summary.length } as React.CSSProperties}>
        {summary.map((x) => (
          <div key={x.title} className="statcard card">
            <span className="stattop">{x.title}</span>
            <span className="statval">{x.value}</span>
            <span className="statsub">{x.sub}</span>
          </div>
        ))}
      </div>

      <nav className="jumpnav" aria-label="On this page">
        <a href="#changed-h">What changed</a>
        <a href="#answers-h">Answers</a>
        <a href="#numbers-h">Numbers</a>
        <a href="#training-h">Training</a>
        {weightOn && days.length ? <a href="#trend-h">Weight trend</a> : null}
        <a href="#reply">{review ? 'Feedback sent' : 'Your reply'}</a>
      </nav>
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
          <section className="card" aria-labelledby="answers-h">
            <h2 id="answers-h" style={{ marginTop: 0 }}>Answers</h2>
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
          <section className="card" aria-labelledby="numbers-h">
            <h2 id="numbers-h" style={{ marginTop: 0 }}>That week's numbers</h2>
            {!rows.length ? <p className="empty">Nothing recorded that week.</p> : (
              <table><tbody>{rows.map((r) => (
                <tr key={r.metric_key}><th scope="row">{NAMES[r.metric_key]}</th><td className="num">{formatMetric(r.metric_key, r.mean === null ? null : Number(r.mean), workspace.units)} <span className="small muted">({r.days_recorded}/7 days)</span></td></tr>
              ))}</tbody></table>
            )}
          </section>
          <section className="card" aria-labelledby="training-h">
            <div className="spread"><h2 id="training-h" style={{ margin: 0 }}>Training that week</h2>
              {pv ? <span className="pill grey">{training.completed}/{training.planned} sessions</span> : null}</div>
            {!pv ? <p className="empty">No programme covered this week.</p> : (
              <>
                <p className="small muted" style={{ marginTop: 4 }}>{pv.programmes.name} (v{pv.version})</p>
                {!training.cards.length ? <p className="empty">No workouts logged that week.</p> : (
                  <div className="sessioncards">{training.cards.map((card) => (
                    <article key={card.workout.id} className="sessioncard">
                      <header>
                        <strong>{card.session?.name ?? 'Session from another programme'}</strong>
                        <span className="small muted">{due(card.workout.local_date)} · {card.minutes !== null ? `${card.minutes} min` : 'time not recorded'} · {card.done_sets} working {card.done_sets === 1 ? 'set' : 'sets'}</span>
                      </header>
                      {card.records.length ? <p style={{ margin: '6px 0 0' }}>{card.records.map((r) => <span key={r.exercise_id + r.reps} className="pill pr" style={{ marginRight: 6 }}>Record: {exName.get(r.exercise_id) ?? r.name} {r.kg} kg × {r.reps} (was {r.previous_kg} kg)</span>)}</p> : null}
                      {[...new Set(card.workout.sets.map((x) => x.exercise_id))].map((exId) => {
                        const done = card.workout.sets.filter((x) => x.exercise_id === exId).sort((a, b) => a.set_number - b.set_number)
                        const insteadOf = done.find((x) => x.substitute_for)?.substitute_for ?? null
                        const px = card.session?.exercises.find((x) => x.exercise_id === (insteadOf ?? exId))
                        const last = previousSets(history, card.workout, exId)
                        return (
                          <details key={exId}>
                            <summary>{exName.get(exId) ?? 'Exercise'}{insteadOf ? <span className="pill grey" style={{ marginLeft: 6 }}>Instead of {exName.get(insteadOf) ?? 'the planned exercise'}</span> : null} <span className="small muted">{done.filter((x) => !x.warmup && x.reps > 0).length === 1 ? '1 set' : `${done.filter((x) => !x.warmup && x.reps > 0).length} sets`}</span></summary>
                            <div className="cmp">
                              <div><h4>Planned</h4>{px ? prescribed(px) : '–'}</div>
                              <div><h4>Done</h4><ol>{done.map((x) => <li key={x.set_number}>{x.reps > 0 ? setText(x, px?.load_unit) : 'Skipped'}</li>)}</ol></div>
                              <div><h4>Last time</h4>{last ? <><span className="muted">{label(last.date)}</span><ol>{last.sets.map((x) => <li key={x.set_number}>{setText(x, px?.load_unit)}</li>)}</ol></> : '–'}</div>
                            </div>
                          </details>
                        )
                      })}
                    </article>
                  ))}</div>
                )}
                {training.unlogged.length ? <p className="small" style={{ marginBottom: 0 }}>Not logged: {training.unlogged.map((s) => s.name).join(', ')}</p> : null}
              </>
            )}
          </section>
          {weightOn && days.length ? (
            <section className="card" aria-labelledby="trend-h">
              <h2 id="trend-h" style={{ marginTop: 0 }}>Weight trend</h2>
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
        <div id="reply" tabIndex={-1}>
          {review ? (
            <section className="card notice">
              <h2 style={{ marginTop: 0 }}>Feedback sent</h2>
              <ul>{[...review.checkin_review_items].sort((a, b) => a.position - b.position).map((i) => <li key={i.position}>{i.body_snapshot}</li>)}</ul>
              {actions.data?.length ? <><h3>Actions</h3><ActionList items={actions.data} /></> : null}
              {next ? <p style={{ marginBottom: 0 }}><Link className="btn" href={`/coach/${ws}/review/${next.checkin_id}`}>Next waiting check-in <Icon name="arrowRight" size={18} /></Link></p>
                : <p className="small muted" style={{ marginBottom: 0 }}>No other check-ins are waiting for a reply.</p>}
            </section>
          ) : (
            <ReviewWorkspace ws={ws} checkinId={c.id} templates={templates.data ?? []} actionTemplates={actionTemplates.data ?? []}
              draft={draft.data as Parameters<typeof ReviewWorkspace>[0]['draft']} today={today}
              currentSteps={steps.data ? Number(steps.data.target) : null}
              next={nextUp ? { href: `/coach/${ws}/review/${nextUp.checkin_id}`, name: nextUp.display_name } : null} />
          )}
        </div>
      </div>
    </>
  )
}
