import { applyRx, dateOf, rxNumber, weekOn, type DayRow } from '@/lib/app/weekly'
import { wasDone } from '@/lib/app/plan'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { formatMetric, fromKg, weightUnit } from '@/lib/domain/units'
import { ReviewWorkspace } from './ReviewWorkspace'
import { ReviewKeys } from './ReviewKeys'
import { toQuestions, formatAnswer } from '@/lib/app/forms'
import { weightFlag, answerChanges, signed, PACE_LABEL, MIN_DAYS_FOR_PACE, type Phase } from '@/lib/app/flags'
import { KG_PER_LB } from '@/lib/domain/units'
import { Series } from '@/components/charts/Series'
import { loadDaily, dailyPoints } from '@/lib/app/client-series'
import { weekTraining, previousSets, setText, prescribed, type PlanSession, type Workout } from '@/lib/app/training'
import { Trace } from '@/components/charts/Trace'
import { answerHighlights, dailyHighlight, topHighlights, weightHighlight } from '@/lib/app/highlights'
import { PageHeader } from '@/components/PageHeader'
import { Icon } from '@/components/Icon'
import { statusOf } from '@/lib/app/queue'
import { loadMealDays } from '@/lib/app/meal-plan-data'
import { fmt, intakeSummary, targetOn, NUTRIENTS } from '@/lib/app/nutrition'
import { loadIntake } from '@/lib/app/intake-days'
import { mealTally } from '@/lib/app/meal-plan'
import { MealAnswers } from '@/components/coach/MealAnswers'
import { DeviceWeek } from '@/components/wearables/DeviceWeek'
import '@/app/wearables.css'
import '@/app/ai.css'
import { VideoPlayer } from '@/components/video/VideoPlayer'
import { clock } from '@/lib/app/video'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const wkday = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
const dnum = (d: string) => new Date(d + 'T12:00:00Z').getUTCDate()
const stamp = (iso: string, tz: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz })

export default async function Review({ params }: { params: Promise<{ ws: string; checkin: string }> }) {
  const { ws, checkin } = await params
  if (!uuid.safeParse(checkin).success) notFound()
  const { supabase, workspace, today } = await loadCoach(ws)
  const { data: c } = await supabase.from('weekly_checkins')
    .select('id, client_id, week_start, submitted_at, questionnaire_id, client_profiles(display_name, created_at), checkin_answers(question_key, option_key, option_keys, num_value, text_value), checkin_reviews(reviewed_at, acknowledged_at, checkin_review_items(position, body_snapshot))')
    .eq('workspace_id', ws).eq('id', checkin).maybeSingle()
  if (!c) notFound()
  // The coach's personal message on the reply (the draft's, or the one sent).
  const [noteDraft, noteSent] = await Promise.all([
    supabase.from('review_drafts').select('note').eq('checkin_id', c.id).maybeSingle(),
    supabase.from('checkin_reviews').select('note').eq('checkin_id', c.id).maybeSingle(),
  ])
  // The reply's video, if the coach recorded one (a draft until the reply is sent).
  const { data: vid } = await supabase.from('checkin_videos').select('id, duration_s, size_bytes, status, viewed_at').eq('checkin_id', c.id).maybeSingle()
  const video = vid?.status === 'ready' ? vid : null
  const weekEnd = addDays(c.week_start, 6)
  const joined = String((c.client_profiles as unknown as { created_at: string }).created_at).slice(0, 10)
  // The weight chart: up to 12 weeks ending with this check-in's week, carried on to today when the
  // check-in is recent. It starts when the client joined, or at their first weigh-in if that is earlier
  // (imported history).
  const loadFrom = addDays(c.week_start, -77)
  const chartTo = [weekEnd, [today, addDays(weekEnd, 28)].sort()[0]!].sort().pop()!
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(c.week_start, i))
  const [questions, options, templates, week, settings, actionTemplates, draft, actions, steps, earlier, daily, phaseRow, prior, assignment, workouts, queue, mealDays] = await Promise.all([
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
    loadDaily(supabase, c.client_id, loadFrom, chartTo),
    // The phase that covers this check-in's week, if any.
    supabase.from('client_phases').select('name, goal, starts_on, ends_on, planned_rate_pct, baseline_kg').eq('client_id', c.client_id)
      .lte('starts_on', addDays(c.week_start, 6)).or(`ends_on.is.null,ends_on.gte.${c.week_start}`).order('starts_on', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('weekly_checkins').select('id, week_start, questionnaire_id, checkin_answers(question_key, option_key, option_keys, num_value, text_value)')
      .eq('client_id', c.client_id).lt('week_start', c.week_start).order('week_start', { ascending: false }).limit(1).maybeSingle(),
    // The programme version that covered this week, with its sessions and prescriptions.
    supabase.from('programme_assignments').select('version_id, starts_on, programme_versions(version, weeks, programmes(name), programme_days(week, day, phase, session_id, rx), programme_sessions(id, name, position, session_exercises(position, exercise_id, sets, rep_low, rep_high, start_kg, load_unit, effort_kind, effort, rest_seconds, tempo, unit, per_side, rx, exercises(name, equipment))))')
      .eq('client_id', c.client_id).lte('starts_on', addDays(c.week_start, 6)).or(`ends_on.is.null,ends_on.gte.${c.week_start}`)
      .order('starts_on', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    // Workouts up to the end of this week (for records and "last time"), newest first, bounded.
    supabase.from('workout_logs').select('id, session_id, local_date, started_at, completed_at, set_logs(exercise_id, set_number, kg, reps, seconds, warmup, substitute_for)')
      .eq('client_id', c.client_id).lte('local_date', addDays(c.week_start, 6)).order('local_date', { ascending: false }).limit(200),
    // Every check-in still waiting for a reply (drafts included), oldest first, for previous / next.
    // Read directly rather than through review_queue, which stops at 50.
    supabase.from('weekly_checkins').select('id, client_profiles!inner(display_name, archived_at), checkin_reviews!left(checkin_id)')
      .eq('workspace_id', ws).is('checkin_reviews', null).is('client_profiles.archived_at', null)
      .order('submitted_at').order('id').limit(1000),
    // Did they stick to the meals you set, day by day.
    loadMealDays(supabase, ws, c.client_id, weekDays),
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
  const days = [...(daily.obs.get('weight') ?? new Map<string, number>())].map(([date, kg]) => ({ date, kg })).sort((a, b) => a.date.localeCompare(b.date))
  const chartFrom = [loadFrom, [joined, days[0]?.date ?? joined].sort()[0]!].sort().pop()!
  const phase: Phase | null = phaseRow.data ? { ...phaseRow.data, goal: phaseRow.data.goal as Phase['goal'],
    planned_rate_pct: phaseRow.data.planned_rate_pct === null ? null : Number(phaseRow.data.planned_rate_pct),
    baseline_kg: phaseRow.data.baseline_kg === null ? null : Number(phaseRow.data.baseline_kg) } : null
  const wf = weightOn ? weightFlag(days, c.week_start, phase) : null
  type PV = { version: number; weeks: number | null; programme_days: DayRow[]; programmes: { name: string }; programme_sessions: { id: string; name: string; position: number;
    session_exercises: { position: number; exercise_id: string; sets: number; rep_low: number; rep_high: number; start_kg: number | null;
      load_unit: string; effort_kind: string | null; effort: number | null; rest_seconds: number | null; tempo: string | null; unit: string; per_side: boolean; rx: unknown; exercises: { name: string; equipment: string } }[] }[] }
  const pv = (assignment.data?.programme_versions ?? null) as unknown as PV | null
  // With a schedule, a session is read with the numbers of the programme week it belongs to (rx 0 = its usual ones).
  const asSession = (ps: PV['programme_sessions'][number], rx = 0, position = ps.position): PlanSession => ({ id: ps.id, name: ps.name, position,
    exercises: [...ps.session_exercises].sort((a, b) => a.position - b.position).map((x) => applyRx(x, rx)).map((x) => ({ exercise_id: x.exercise_id, name: x.exercises.name,
      equipment: x.exercises.equipment, sets: x.sets, rep_low: x.rep_low, rep_high: x.rep_high, kg: x.start_kg === null ? null : Number(x.start_kg),
      load_unit: x.load_unit === 'lb' ? 'lb' as const : 'kg' as const, effort_kind: x.effort_kind === 'rpe' || x.effort_kind === 'rir' ? x.effort_kind : null,
      effort: x.effort === null ? null : Number(x.effort), rest_seconds: x.rest_seconds, tempo: x.tempo,
      unit: x.unit === 'seconds' ? 'seconds' as const : 'reps' as const, per_side: x.per_side })) })
  const starts = assignment.data?.starts_on as string | undefined
  const ps = (id: string) => pv?.programme_sessions.find((x) => x.id === id)
  const plan: PlanSession[] = !pv ? [] : !pv.weeks || !starts ? pv.programme_sessions.map((x) => asSession(x))
    : pv.programme_days.map((d) => ({ d, on: dateOf(starts, d.week, d.day) })).filter((x) => x.on >= c.week_start && x.on <= addDays(c.week_start, 6))
      .sort((a, b) => a.on.localeCompare(b.on)).map(({ d }, i) => asSession(ps(d.session_id)!, d.rx, i + 1))
  const sessionOn = pv?.weeks && starts ? (w: Workout) => { const x = ps(w.session_id); return x ? asSession(x, rxNumber(pv.programme_days, x.id, weekOn(starts, w.local_date, pv.weeks!).week)) : null } : undefined
  const history: Workout[] = (workouts.data ?? []).map((w) => ({ id: w.id, session_id: w.session_id, local_date: w.local_date, started_at: w.started_at,
    completed_at: w.completed_at, sets: w.set_logs.map((x) => ({ ...x, kg: Number(x.kg) })) }))
  const training = weekTraining(c.week_start, plan, history, sessionOn)
  const exName = new Map((pv?.programme_sessions ?? []).flatMap((p) => p.session_exercises.map((x) => [x.exercise_id, x.exercises.name] as [string, string])))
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
  const units = workspace.units
  const tz = workspace.time_zone

  // Previous / next among check-ins still waiting for a reply (drafts included), oldest first.
  const waiting = ((queue.data ?? []) as unknown as { id: string; client_profiles: { display_name: string } }[])
    .map((x) => ({ checkin_id: x.id, display_name: x.client_profiles.display_name }))
  const at = waiting.findIndex((x) => x.checkin_id === c.id)
  const prev = at > 0 ? waiting[at - 1]! : null
  const next = at >= 0 ? waiting[at + 1] ?? null : waiting[0] ?? null
  const after = waiting.filter((x) => x.checkin_id !== c.id)
  const nextUp = at >= 0 ? (waiting[at + 1] ?? waiting[at - 1] ?? null) : after[0] ?? null
  const st = statusOf({ id: c.id, client_id: c.client_id, name, week_start: c.week_start, submitted_at: c.submitted_at,
    reviewed_at: review?.reviewed_at ?? null, acknowledged_at: null, draft_at: draft.data?.updated_at ?? null, actions_total: 0, actions_done: 0 }, new Date())
  const sentOn = new Date(c.submitted_at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz })
  const reviewHref = (id: string) => `/coach/${ws}/review/${id}`

  // The week day by day: each measure for each of the seven days, the weekly average from
  // metric_weekly (the figure used everywhere else), and the workouts logged. A blank day is "no entry".
  const mealsAsked = workspace.nutrition_on ? mealDays.filter((m) => m.asked) : []
  const mealAnswers = mealsAsked.flatMap((m) => (m.answer ? [{ ...m.answer, local_date: m.date }] : []))
  const tally = mealTally(mealAnswers)
  const means = new Map(((week.data ?? []) as { metric_key: string; days_recorded: number; mean: number | null }[]).map((r) => [r.metric_key, r]))
  const stepTarget = daily.targets.find((t) => t.metric_key === 'steps' && t.starts_on <= weekEnd && (!t.ends_on || t.ends_on >= weekEnd))?.target ?? null
  const sleepTarget = daily.targets.find((t) => t.metric_key === 'sleep_hours' && t.starts_on <= weekEnd && (!t.ends_on || t.ends_on >= weekEnd))?.target ?? null
  const cell = (key: string, v: number) => key === 'weight' ? fromKg(v, units).toFixed(1) : key === 'steps' ? Math.round(v).toLocaleString('en-GB')
    : key === 'sleep_hours' ? (Math.round(v * 10) / 10).toFixed(1) : String(Math.round(v * 10) / 10)
  const MEASURES = [
    ...(weightOn ? [{ key: 'weight', name: 'Body weight', unit: weightUnit(units), note: null as string | null }] : []),
    { key: 'steps', name: 'Steps', unit: '', note: stepTarget ? `Target ${stepTarget.toLocaleString('en-GB')}` : null },
    { key: 'sleep_hours', name: 'Sleep', unit: 'h', note: sleepTarget ? `Target ${sleepTarget} h` : null },
    { key: 'energy', name: 'Energy', unit: '1 to 5', note: null },
    { key: 'hunger', name: 'Hunger', unit: '1 to 5', note: null },
  ].filter((m) => m.key === 'weight' || (means.get(m.key)?.days_recorded ?? 0) > 0 || weekDays.some((d) => daily.obs.get(m.key)?.has(d)))
  // Calories and macros, from meals logged here or MyFitnessPal.
  const food = workspace.nutrition_on ? await loadIntake(supabase, c.client_id, c.week_start, weekEnd) : null
  const eaten = food ? intakeSummary(food.days, food.targets, weekDays) : null
  const weekWorkouts = history.filter((w) => w.local_date >= c.week_start && w.local_date <= weekEnd)
  const sessionName = new Map(plan.map((ps) => [ps.id, ps.name]))
  const loggedDays = weekDays.filter((d) => food?.days.has(d) || [...daily.obs.values()].some((m) => m.has(d)) || weekWorkouts.some((w) => w.local_date === d)).length

  // The week at a glance, from the same records as the sections below.
  const lastWeek = (key: string) => Array.from({ length: 7 }, (_, i) => daily.obs.get(key)?.get(addDays(c.week_start, i - 7))).filter((v): v is number => v !== undefined)
  const thisWeek = (key: string) => weekDays.map((d) => daily.obs.get(key)?.get(d)).filter((v): v is number => v !== undefined)
  const highlights = topHighlights([
    ...answerHighlights(changes, form),
    weightHighlight(wf, wv, wu),
    dailyHighlight('steps', thisWeek('steps'), lastWeek('steps')),
    dailyHighlight('sleep_hours', thisWeek('sleep_hours'), lastWeek('sleep_hours')),
  ])
  // The fortnight behind a highlight: last week, then this one. A missing day is a gap.
  const TRACE_NAME: Record<string, string> = { weight: 'Body weight', steps: 'Steps', sleep_hours: 'Hours slept', energy: 'Daily energy, 1 to 5' }
  const fortnight = (key: string) => Array.from({ length: 14 }, (_, i) => {
    const d = addDays(c.week_start, i - 7), v = daily.obs.get(key)?.get(d)
    return { label: `${wkday(d)} ${label(d)}`, value: v ?? null, text: v === undefined ? 'No entry' : `${cell(key, v)}${key === 'weight' ? ` ${wu}` : key === 'steps' ? ' steps' : key === 'sleep_hours' ? ' h' : ' of 5'}` }
  })
  const changed = changes.filter((x) => !['same', 'new', 'written'].includes(x.status)).length
  const earlierDone = (earlier.data ?? []).filter((a) => a.completed_at).length
  const summary: { title: string; value: string; sub: string; define: string }[] = [
    ...(wf ? [wf.current.mean === null ? { title: 'Body weight', value: '–', sub: 'No weigh-ins this week', define: 'Average of the weigh-ins in the check-in week.' }
      : { title: 'Body weight', value: `${wv(wf.current.mean).toFixed(1)} ${wu}`,
        sub: wf.change_kg !== null ? `${signed(wv(wf.change_kg), 1)} ${wu} on the week before` : `${wf.current.days}/7 days weighed`,
        define: 'Average of the weigh-ins in the check-in week, against the week before.' }] : []),
    { title: 'Days logged', value: `${loggedDays}/7`, sub: 'Days with any entry or workout', define: 'Days in the check-in week with at least one entry or a logged workout.' },
    pv ? { title: 'Training', value: `${training.completed}/${training.planned}`, sub: 'Planned sessions done', define: 'Sessions from their programme logged in the check-in week.' }
      : { title: 'Training', value: '–', sub: 'No programme that week', define: 'Sessions from their programme logged in the check-in week.' },
    ...(mealsAsked.length ? [{ title: 'Stuck to meals', value: mealAnswers.length ? (tally.of ? `${tally.yes}/${tally.of}` : `${tally.wholeYes}/${tally.whole}`) : '–',
      sub: mealAnswers.length ? `${tally.of ? 'Meals' : 'Days'} they said Yes${mealAnswers.length < mealsAsked.length ? `; ${mealsAsked.length - mealAnswers.length} ${mealsAsked.length - mealAnswers.length === 1 ? 'day' : 'days'} not answered` : ''}` : 'No answers that week',
      define: 'Meals in the check-in week they said Yes to sticking to, out of the ones they answered about. Older answers were for a whole day; those are listed below but not counted as meals.' }] : []),
    prior.data ? { title: 'Answers', value: String(changed), sub: changed === 1 ? 'Changed since last week' : 'Changed since last week', define: 'Answers that differ from their previous check-in.' }
      : { title: 'Answers', value: String(form.length), sub: 'First check-in', define: 'Their first check-in, so there is nothing to compare.' },
    ...(earlier.data?.length ? [{ title: 'Earlier actions', value: `${earlierDone}/${earlier.data.length}`, sub: 'Done from recent replies', define: 'Actions from your last five replies, and how many they ticked off.' }] : []),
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
  const weightPts = weightOn ? dailyPoints(daily, 'weight', chartFrom, chartTo, units) : []
  const nd = <><span aria-hidden="true">–</span><span className="sr">No entry</span></>

  return (
    <div className="reviewpage">
      <PageHeader back={{ href: `/coach/${ws}/checkins`, label: 'Check-ins' }} title={name}
        badge={<span className={`sbadge ${st}`}>{review ? 'Feedback sent' : draft.data ? 'Draft in progress' : st === 'overdue' ? 'Overdue' : 'Waiting for your reply'}</span>}
        sub={<>Week of {label(c.week_start)} to {label(weekEnd)} · Sent {sentOn}</>}
        actions={<>
          <nav className="pager" aria-label="Waiting check-ins">
            {at >= 0 ? <span className="small muted">{at + 1} of {waiting.length} waiting for a reply</span>
              : <span className="small muted">{waiting.length ? `${waiting.length} waiting for a reply` : 'Nothing else is waiting for a reply'}</span>}
            <span className="pagerbtns">
              {prev ? <Link className="btn small secondary" href={reviewHref(prev.checkin_id)} rel="prev" title="Previous (K)"><Icon name="arrowLeft" size={15} /> Previous<span className="sr">: {prev.display_name}</span></Link>
                : <span className="btn small secondary" aria-disabled="true"><Icon name="arrowLeft" size={15} /> Previous</span>}
              {next ? <Link className="btn small secondary" href={reviewHref(next.checkin_id)} rel="next" title="Next (J)">{at >= 0 ? 'Next' : 'First waiting'}<span className="sr">: {next.display_name}</span> <Icon name="arrowRight" size={15} /></Link>
                : <span className="btn small secondary" aria-disabled="true">Next <Icon name="arrowRight" size={15} /></span>}
            </span>
          </nav>
          <Link className="btn secondary" href={`/coach/${ws}/clients/${c.client_id}`}><Icon name="users" size={15} /> Profile</Link>
        </>} />
      <ReviewKeys next={next ? reviewHref(next.checkin_id) : null} prev={prev ? reviewHref(prev.checkin_id) : null} />

      <nav className="jumpnav" aria-label="On this page">
        <a href="#changed-h">What changed</a>
        <a href="#answers-h">Answers</a>
        <a href="#days-h">Day by day</a>
        <a href="#training-h">Training</a>
        {mealsAsked.length ? <a href="#meals-h">Meals</a> : null}
        {weightOn && days.length ? <a href="#trend-h">Weight trend</a> : null}
        {review ? <a href="#reply" className="tojump">Feedback sent</a> : null}
      </nav>
      <div className="reviewgrid">
        <div className="reviewmain">
          <section className="card panel changedpanel" aria-labelledby="changed-h">
            <header className="panelbar"><h2 id="changed-h">What changed</h2><span className="small muted">Only you see this</span></header>
            <div className="panelbody">
              {highlights.length ? (
                <ul className="hls">
                  {highlights.map((h) => {
                    const pts = h.metric ? fortnight(h.metric) : []
                    const drawn = pts.filter((q) => q.value !== null).length >= 4
                    return (
                      <li key={h.key} className={h.tone}>
                        <a href={h.href}>{h.text}</a>
                        {drawn ? <div className="hltrace"><span className="small muted">{TRACE_NAME[h.metric!]}, two weeks</span><Trace name={`${TRACE_NAME[h.metric!]}, last two weeks`} points={pts} from={7} height={40} /></div> : null}
                      </li>
                    )
                  })}
                </ul>
              ) : <p className="hlnone">{prior.data ? 'Nothing moved enough to call out this week.' : 'This is their first check-in, so there is nothing to compare yet.'}</p>}
              <details className="alldiff">
              <summary>{wf ? (changes.length ? 'Every change and the weight calculation' : 'The weight calculation') : 'Every change'}</summary>
              {wf ? (
                wf.current.mean === null ? <p className="small">No weigh-ins this week.</p> : (
                  <div className="flagblock">
                    <p><strong>Body weight</strong> averaged <strong>{wv(wf.current.mean).toFixed(1)} {wu}</strong> <span className="muted">({wf.current.days}/7 days)</span></p>
                    {wf.change_kg !== null ? (
                      <p>{signed(wv(wf.change_kg), 1)} {wu} on the week before ({wv(wf.previous.mean!).toFixed(1)} {wu}, {wf.previous.days}/7 days){wf.rate_pct !== null ? <>, <strong>{signed(wf.rate_pct, 2)}%</strong></> : null}</p>
                    ) : <p className="muted">No weigh-ins the week before, so there is no weekly change.</p>}
                    {phase ? (
                      <p>Phase <strong>{phase.name}</strong>{wf.planned_pct !== null ? <>: planned {signed(wf.planned_pct, 2)}% a week</> : null}
                        {wf.since_phase_kg !== null ? <>; {signed(wv(wf.since_phase_kg), 1)} {wu} since it started ({wv(phase.baseline_kg!).toFixed(1)} {wu})</> : null}</p>
                    ) : <p className="muted">No phase set. <Link href={`/coach/${ws}/clients/${c.client_id}?tab=goals`}>Set one</Link> to compare against a planned rate.</p>}
                    {wf.pace && phase ? <p><span className={`sbadge ${wf.pace === 'on_plan' || wf.pace === 'slower' ? 'muted' : 'attn'}`}>{PACE_LABEL[wf.pace](phase.goal)}</span></p>
                      : wf.pace_reason && phase && phase.goal !== 'maintain' ? <p className="small muted">No pace comparison: {wf.pace_reason}</p> : null}
                  </div>
                )
              ) : null}
              {changes.length ? (() => {
                const moved = changes.filter((x) => !['same', 'new', 'written'].includes(x.status))
                const same = changes.filter((x) => x.status === 'same')
                const Item = ({ x }: { x: (typeof changes)[number] }) => (
                  <li><a href={`#a-${x.key}`}>{x.prompt}</a>{' '}
                    {x.status === 'same' ? <span className="muted">unchanged at {x.to}</span>
                      : <span>{x.from} → <strong>{x.to}</strong>{x.delta !== null ? <span className="muted"> ({x.status === 'down' ? 'down' : 'up'} {Math.abs(x.delta)})</span> : null}</span>}</li>
                )
                return (
                  <>
                    {moved.length ? <ul className="changelist">{moved.map((x) => <Item key={x.key} x={x} />)}</ul>
                      : <p className="small muted">Every answer is the same as last week.</p>}
                    {same.length && moved.length ? (
                      <details className="samelist">
                        <summary>{same.length === 1 ? '1 answer unchanged' : `${same.length} answers unchanged`}</summary>
                        <ul className="changelist">{same.map((x) => <Item key={x.key} x={x} />)}</ul>
                      </details>
                    ) : null}
                  </>
                )
              })() : <p className="small muted">No answers to compare.</p>}
              <details className="howto">
                <summary>How this is worked out</summary>
                <p className="small muted">Weekly change compares the average weigh-in of each week: 100 × (this week − week before) ÷ week before. Pace needs at least {MIN_DAYS_FOR_PACE} weigh-ins in each week.</p>
              </details>
              </details>
            </div>
          </section>

          <div className="statgrid" style={{ '--n': summary.length } as React.CSSProperties}>
            {summary.map((x) => (
              <div key={x.title} className="statcard card">
                <span className="stattop" title={x.define}>{x.title}</span>
                <span className="statval">{x.value}</span>
                <span className="statsub">{x.sub}</span>
              </div>
            ))}
          </div>

          <section className="card panel" aria-labelledby="answers-h">
            <header className="panelbar"><h2 id="answers-h">Answers</h2>{prior.data ? <span className="small muted">{changed === 1 ? '1 changed' : `${changed} changed`}</span> : null}</header>
            <div className="scroll">
              <table className="answers">
                {prior.data ? <thead><tr><th scope="col">Question</th><th scope="col">This week</th><th scope="col">Week before</th></tr></thead> : null}
                <tbody>{form.map((q) => {
                  const ch = changeOf(q.key)
                  const moved = ch && !['same', 'new', 'written'].includes(ch.status)
                  return (
                    <tr key={q.key} id={`a-${q.key}`} tabIndex={-1} className={`anchorrow${moved ? ' moved' : ''}`}>
                      <th scope="row">{q.prompt}</th>
                      <td>{formatAnswer(q, c.checkin_answers.find((a) => a.question_key === q.key))}
                        {moved && ch!.delta !== null ? <span className={`chg ${ch!.status}`}><Icon name={ch!.status === 'down' ? 'arrowDown' : 'arrowUp'} size={12} />{Math.abs(ch!.delta)}</span> : moved ? <span className="chg">Changed</span> : null}</td>
                      {prior.data ? <td className="muted">{ch && ch.status !== 'new' ? ch.from : '–'}</td> : null}
                    </tr>
                  )
                })}</tbody>
              </table>
            </div>
          </section>

          <DeviceWeek supabase={supabase} ws={ws} client={c.client_id} name={name} weekStart={c.week_start} stepTarget={steps.data ? Number((steps.data as { target: number }).target) : null} />

          <section className="card panel" aria-labelledby="days-h">
            <header className="panelbar"><h2 id="days-h">Day by day</h2><span className="small muted">{loggedDays} of 7 days logged</span></header>
            {/* focusable so keyboard users can scroll the week sideways on a phone */}
            <div className="scroll" tabIndex={0} role="region" aria-labelledby="days-h">
              <table className="weekgrid">
                <thead><tr>
                  <th scope="col"><span className="sr">Measure</span></th>
                  {weekDays.map((d) => <th key={d} scope="col" className="num"><span>{wkday(d)}</span> {dnum(d)}</th>)}
                  <th scope="col" className="num avg">Average</th>
                </tr></thead>
                <tbody>
                  {MEASURES.map((m) => {
                    const vals = daily.obs.get(m.key) ?? new Map<string, number>()
                    const wk = means.get(m.key)
                    return (
                      <tr key={m.key}>
                        <th scope="row">{m.name}{m.unit ? <span className="unit">{m.unit}</span> : null}{m.note ? <span className="cellsub">{m.note}</span> : null}</th>
                        {weekDays.map((d) => {
                          const v = vals.get(d)
                          return <td key={d} className={`num${v === undefined ? ' nd' : ''}`}>{v === undefined ? nd : cell(m.key, v)}</td>
                        })}
                        <td className="num avg">{wk && wk.mean !== null ? <>{formatMetric(m.key, Number(wk.mean), units).replace(/ (kg|lb|h)$/, '')}<span className="avgn" title={`${wk.days_recorded} of 7 days recorded`}>{wk.days_recorded}/7</span></> : nd}</td>
                      </tr>
                    )
                  })}
                  {food ? NUTRIENTS.filter((n) => weekDays.some((d) => (food.days.get(d)?.[n.key] ?? null) !== null)).map((n) => {
                    const target = targetOn(food.targets, n.key, weekEnd), had = weekDays.filter((d) => (food.days.get(d)?.[n.key] ?? null) !== null).length
                    return (
                      <tr key={n.key}>
                        <th scope="row">{n.label}<span className="unit">{n.unit}</span>{target ? <span className="cellsub">Target {fmt(target)}</span> : null}</th>
                        {weekDays.map((d) => { const v = food.days.get(d)?.[n.key] ?? null; return <td key={d} className={`num${v === null ? ' nd' : ''}`}>{v === null ? nd : fmt(v)}</td> })}
                        <td className="num avg">{fmt(eaten!.avg[n.key]!)}<span className="avgn" title={`${had} of 7 days recorded`}>{had}/7</span></td>
                      </tr>
                    )
                  }) : null}
                  <tr>
                    <th scope="row">Workouts</th>
                    {weekDays.map((d) => {
                      const ws_ = weekWorkouts.filter((w) => w.local_date === d)
                      return <td key={d} className={`wk${ws_.length ? '' : ' nd'}`}>{ws_.length ? ws_.map((w) => <span key={w.id} className="wkname" title={sessionName.get(w.session_id ?? '') ?? 'Workout'}>{sessionName.get(w.session_id ?? '') ?? 'Workout'}</span>) : nd}</td>
                    })}
                    <td className="num avg">{weekWorkouts.length}{pv ? <span className="avgn" title={`${training.planned} sessions planned`}>of {training.planned}</span> : null}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="card panel" aria-labelledby="training-h">
            <header className="panelbar"><h2 id="training-h">Training that week</h2>
              {pv ? <span className="small muted">{training.planned ? `${training.completed}/${training.planned} sessions` : 'No sessions scheduled'} · {pv.programmes.name} (v{pv.version})</span> : null}</header>
            <div className="panelbody">
              {!pv ? <p className="empty">No programme covered this week.</p> : (
                <>
                  {!training.cards.length ? <p className="empty">No workouts logged that week.</p> : (
                    <div className="sessioncards">{training.cards.map((card) => (
                      <article key={card.workout.id} className="sessioncard">
                        <header>
                          <strong>{card.session?.name ?? 'Session from another programme'}</strong>
                          <span className="small muted">{due(card.workout.local_date)} · {card.minutes !== null ? `${card.minutes} min` : 'time not recorded'} · {card.done_sets} working {card.done_sets === 1 ? 'set' : 'sets'}</span>
                        </header>
                        {card.records.length ? <p className="records">{card.records.map((r) => <span key={r.exercise_id + r.reps} className="pill pr">Record: {exName.get(r.exercise_id) ?? r.name} {r.kg} kg × {r.reps} (was {r.previous_kg} kg)</span>)}</p> : null}
                        {[...new Set(card.workout.sets.map((x) => x.exercise_id))].map((exId) => {
                          const done = card.workout.sets.filter((x) => x.exercise_id === exId).sort((a, b) => a.set_number - b.set_number)
                          const insteadOf = done.find((x) => x.substitute_for)?.substitute_for ?? null
                          const px = card.session?.exercises.find((x) => x.exercise_id === (insteadOf ?? exId))
                          const last = previousSets(history, card.workout, exId)
                          const n = done.filter((x) => !x.warmup && wasDone(x)).length
                          return (
                            <details key={exId}>
                              <summary>{exName.get(exId) ?? 'Exercise'}{insteadOf ? <span className="pill grey">Instead of {exName.get(insteadOf) ?? 'the planned exercise'}</span> : null} <span className="small muted">{n === 1 ? '1 set' : `${n} sets`}</span></summary>
                              <div className="cmp">
                                <div><h4>Planned</h4>{px ? prescribed(px) : '–'}</div>
                                <div><h4>Done</h4><ol>{done.map((x) => <li key={x.set_number}>{wasDone(x) ? setText(x, px?.load_unit) : 'Skipped'}</li>)}</ol></div>
                                <div><h4>Last time</h4>{last ? <><span className="muted">{label(last.date)}</span><ol>{last.sets.map((x) => <li key={x.set_number}>{setText(x, px?.load_unit)}</li>)}</ol></> : '–'}</div>
                              </div>
                            </details>
                          )
                        })}
                      </article>
                    ))}</div>
                  )}
                  {training.unlogged.length ? <p className="small unlogged">Not logged: {training.unlogged.map((s) => s.name).join(', ')}</p> : null}
                </>
              )}
            </div>
          </section>

          {mealsAsked.length ? (
            <section className="card panel" aria-labelledby="meals-h">
              <header className="panelbar"><h2 id="meals-h">Did they stick to their meals?</h2>
                <span className="small muted">{mealAnswers.length ? tally.text : 'No answers that week'}</span></header>
              <MealAnswers rows={mealAnswers} days={mealsAsked.map((m) => m.date)} />
              <footer className="panelfoot"><Link className="link" href={`/coach/${ws}/nutrition/${c.client_id}`}>Open their meal plan</Link></footer>
            </section>
          ) : null}

          {weightOn && days.length ? (
            <section className="card panel" aria-labelledby="trend-h">
              <header className="panelbar"><h2 id="trend-h">Weight trend</h2></header>
              <div className="chartbox">
                <Series name="Weight" unit={wu} dp={1} kind="line" avg7 headline="trend" points={weightPts}
                  targetName={phase ? `${phase.name} plan` : 'Phase plan'} periodName={`from ${label(chartFrom)} to ${label(chartTo)}`}
                  empty="No weigh-ins in this period." mark={{ from: c.week_start, to: weekEnd, label: 'Check-in week' }} />
              </div>
            </section>
          ) : null}

          {earlier.data?.length ? (
            <section className="card panel" aria-labelledby="earlier-h">
              <header className="panelbar"><h2 id="earlier-h">Earlier actions</h2><span className="small muted">{earlierDone} of {earlier.data.length} done</span></header>
              <div className="panelbody"><ActionList items={earlier.data} /></div>
            </section>
          ) : null}
        </div>
        <div id="reply" className="replycol" tabIndex={-1}>
          {review ? (
            <section className="card panel sentpanel" aria-labelledby="sent-h">
              <header className="panelbar"><h2 id="sent-h">Feedback sent</h2><span className="small muted">{stamp(review.reviewed_at, tz)}</span></header>
              <div className="panelbody">
                <p className="small">{review.acknowledged_at ? <><span className="sbadge reviewed">Read</span> {stamp(review.acknowledged_at, tz)}</> : <span className="sbadge muted">Not read yet</span>}</p>
                {video ? (
                  <div className="vidreply">
                    <VideoPlayer ws={ws} videoId={video.id} label={`Your video for ${name}`} />
                    <p className="small muted vidmeta"><Icon name="video" size={14} /> {clock(video.duration_s)} · {video.viewed_at ? `Watched ${stamp(video.viewed_at, tz)}` : 'Not watched yet'}</p>
                  </div>
                ) : null}
                {noteSent?.data?.note ? <p className="sentnote" style={{ whiteSpace: 'pre-wrap' }}>{noteSent.data.note}</p> : null}
                <ol className="sentlist">{[...review.checkin_review_items].sort((a, b) => a.position - b.position).map((i) => <li key={i.position}>{i.body_snapshot}</li>)}</ol>
                {actions.data?.length ? <><h3>Actions</h3><ActionList items={actions.data} /></> : null}
              </div>
              <footer className="panelfoot">
                {next ? <Link className="btn" href={reviewHref(next.checkin_id)}>Next waiting check-in <Icon name="arrowRight" size={15} /></Link>
                  : <span className="small muted">No other check-ins are waiting for a reply.</span>}
              </footer>
            </section>
          ) : (
            <ReviewWorkspace ws={ws} checkinId={c.id} clientName={name} templates={templates.data ?? []} actionTemplates={actionTemplates.data ?? []}
              draft={(draft.data ? { ...draft.data, note: noteDraft?.data?.note ?? null } : null) as Parameters<typeof ReviewWorkspace>[0]['draft']} today={today}
              currentSteps={steps.data ? Number(steps.data.target) : null}
              page cues={highlights.map((h) => h.text)}
              next={nextUp ? { href: reviewHref(nextUp.checkin_id), name: nextUp.display_name } : null}
              video={video ? { id: video.id, duration_s: video.duration_s, size_bytes: Number(video.size_bytes) } : null} />
          )}
        </div>
      </div>
    </div>
  )
}
