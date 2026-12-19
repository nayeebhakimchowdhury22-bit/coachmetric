import Link from 'next/link'
import { toQuestions, formatAnswer } from '@/lib/app/forms'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { loadProgress } from '@/lib/app/progress'
import { formatMetric } from '@/lib/domain/units'
import { ProgressTables } from '@/components/Progress'
import { AssignForm, ArchiveButton, TargetForm, PhaseForm, EndPhaseButton } from './ClientControls'
import { WeightTrend } from '@/components/WeightTrend'
import { HabitWeek } from '@/components/HabitWeek'
import { loadHabits, lockedText } from '@/lib/app/habit-data'
import { TIERS, ruleText } from '@/lib/app/habits'
import { AssignHabit, AssignmentButtons } from './HabitControls'
import { ScheduleForm } from './ScheduleForm'
import { DAYS } from '@/lib/app/calendar'
import { EraseClient } from '@/components/PrivacyRequests'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function ClientDetail({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const { supabase, workspace, today } = await loadCoach(ws)
  const { data: client } = await supabase.from('client_profiles').select('id, display_name, archived_at, created_at').eq('workspace_id', ws).eq('id', id).maybeSingle()
  if (!client) notFound()

  const [progress, targets, assignments, versions, checkins, settings, actions, intake, phases, weights, habitCards, habitLib, rules] = await Promise.all([
    loadProgress(supabase, id, today, 6),
    supabase.from('client_targets').select('metric_key, target, starts_on').eq('client_id', id).is('ends_on', null),
    supabase.from('programme_assignments').select('id, version_id, starts_on, ends_on, programme_versions(version, programmes(name))').eq('client_id', id).order('starts_on', { ascending: false }).limit(5),
    supabase.from('programme_versions').select('id, version, programmes!inner(name, archived_at)').eq('workspace_id', ws).not('published_at', 'is', null).is('programmes.archived_at', null).order('created_at', { ascending: false }).limit(50),
    supabase.from('weekly_checkins').select('id, week_start, checkin_reviews(reviewed_at, acknowledged_at)').eq('client_id', id).order('week_start', { ascending: false }).limit(6),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', id),
    supabase.from('client_actions').select('id, body_snapshot, due_on, completed_at').eq('client_id', id).order('due_on', { ascending: false }).limit(8),
    supabase.from('intake_submissions').select('questionnaire_id, submitted_at, intake_answers(question_key, option_key, option_keys, num_value)').eq('client_id', id).maybeSingle(),
    supabase.from('client_phases').select('id, name, goal, starts_on, ends_on, planned_rate_pct, baseline_kg').eq('client_id', id).order('starts_on', { ascending: false }).limit(10),
    supabase.from('metric_observations').select('local_date, value').eq('client_id', id).eq('metric_key', 'weight').order('local_date').limit(800),
    loadHabits(supabase, id, today),
    supabase.from('habits').select('id, name, tier').eq('workspace_id', ws).is('archived_at', null).order('name').limit(300),
    supabase.from('session_rules').select('session_id, weekday, local_time, valid_from, valid_to').eq('client_id', id).or(`valid_to.is.null,valid_to.gte.${today}`).order('valid_from').order('weekday').order('local_time').limit(50),
  ])
  const openAssignment = assignments.data?.find((a) => a.ends_on === null) ?? null
  const { data: planSessions } = openAssignment ? await supabase.from('programme_sessions').select('id, name').eq('version_id', openAssignment.version_id).order('position') : { data: null }
  // The plan going forward: every open-ended rule (a "this and later" move starts a new one on its own date).
  const plan = (rules.data ?? []).filter((r) => r.valid_to === null).sort((a, b) => a.weekday - b.weekday || a.local_time.localeCompare(b.local_time))
  const planKey = plan.map((r) => `${r.session_id}${r.weekday}${r.local_time}${r.valid_from}`).join('|') || 'new'
  const sName = (sid: string) => planSessions?.find((x) => x.id === sid)?.name ?? 'Session'
  const [iq, io] = intake.data ? await Promise.all([
    supabase.from('questionnaire_questions').select('key, prompt, position, kind, required, min_value, max_value, unit').eq('questionnaire_id', intake.data.questionnaire_id),
    supabase.from('questionnaire_options').select('question_key, key, label, position').eq('questionnaire_id', intake.data.questionnaire_id),
  ]) : [null, null]
  const intakeQs = toQuestions(iq?.data ?? [], io?.data ?? [])
  const t = (k: string) => targets.data?.find((x) => x.metric_key === k)
  const vName = (v: unknown) => { const x = v as { version: number; programmes: { name: string } } | null; return x ? `${x.programmes.name} (v${x.version})` : '' }
  const showWeight = !!settings.data?.find((s) => s.metric_key === 'weight')?.enabled
  const openPhase = phases.data?.find((p) => !p.ends_on) ?? null
  const GOAL: Record<string, string> = { lose: 'Lose', gain: 'Gain', maintain: 'Maintain' }

  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/clients`, label: 'Clients' }} title={client.display_name}
        badge={client.archived_at ? <span className="sbadge muted">Archived</span> : null}
        actions={<Link className="btn secondary noprint" href={`/coach/${ws}/clients/${id}/report`}>Print report</Link>} />
      {client.archived_at ? <p className="card notice">Archived on {new Date(client.archived_at).toLocaleDateString('en-GB')}. They can read their history but can't add to it.</p> : null}

      <ProgressTables metrics={progress.metrics} training={progress.training} units={workspace.units} today={today} showWeight={showWeight} />

      {showWeight ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Weight trend</h2>
          <WeightTrend days={(weights.data ?? []).map((r) => ({ date: r.local_date, kg: Number(r.value) }))} units={workspace.units} today={today}
            phase={openPhase ? { name: openPhase.name, starts_on: openPhase.starts_on, ends_on: openPhase.ends_on } : null} />
        </section>
      ) : null}

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Habits</h2>
        {!habitCards.some((h) => h.tier === 'foundation') ? <p className="card notice small">Assign a Foundation habit first. Growth and Mastery habits stay locked until every Foundation habit reaches 75% over the last 30 days.</p> : null}
        {!habitCards.length ? <p className="empty">No habits assigned.</p> : (
          <div className="habitlist">{habitCards.map((h) => (
            <div key={h.id} className="habitrow">
              <div className="spread">
                <span><strong>{h.name}</strong> <span className="pill grey">{TIERS.find((t) => t.k === h.tier)?.label}</span>{h.paused ? <> <span className="pill grey">Paused</span></> : null}{h.locked ? <> <span className="pill warn">Locked</span></> : null}</span>
                {!client.archived_at ? <AssignmentButtons ws={ws} clientId={id} id={h.id} paused={h.paused} /> : null}
              </div>
              <span className="small muted">{ruleText(h.rule)} · from {label(h.starts_on)}{h.ends_on ? ` to ${label(h.ends_on)}` : ''}</span>
              <HabitWeek markers={h.week.markers} rule={h.rule} done={h.week.done} due={h.week.due} />
              <span className="small">Last 30 days: {h.opportunities ? <><strong>{h.successes}/{h.opportunities}</strong> ({Math.floor((100 * h.successes) / h.opportunities)}%){h.met ? ' · reaches 75%' : ' · below 75%'}</> : 'not enough history yet'}</span>
              {h.locked ? <span className="small muted">{lockedText(habitCards, today, true)}</span> : null}
            </div>
          ))}</div>
        )}
        {!client.archived_at ? <><h3>Assign a habit</h3><AssignHabit ws={ws} clientId={id} today={today} habits={(habitLib.data ?? []).map((h) => ({ id: h.id, label: `${h.name} (${TIERS.find((t) => t.k === h.tier)?.label})` }))} /></> : null}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Check-ins</h2>
        {!checkins.data?.length ? <p className="empty">No check-ins yet.</p> : (
          <ul className="list">
            {checkins.data.map((c) => {
              const r = Array.isArray(c.checkin_reviews) ? c.checkin_reviews[0] : c.checkin_reviews
              return (
                <li key={c.id}>
                  <span>Week of {label(c.week_start)}</span>
                  {r ? <Link className="pill grey" href={`/coach/${ws}/review/${c.id}`}>{r.acknowledged_at ? 'Feedback read' : 'Feedback sent'}</Link>
                    : <Link className="btn small" href={`/coach/${ws}/review/${c.id}`}>Review</Link>}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="card" id="intake">
        <h2 style={{ marginTop: 0 }}>Starting answers</h2>
        {!intake.data ? <p className="empty">Not answered yet. Your client sees a prompt on their Today page.</p> : (
          <table><tbody>{intakeQs.map((q) => {
            const a = intake.data!.intake_answers.find((x) => x.question_key === q.key)
            return <tr key={q.key}><th scope="row">{q.prompt}</th><td>{formatAnswer(q, a)}</td></tr>
          })}</tbody></table>
        )}
      </section>

      {actions.data?.length ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Actions</h2>
          <ul className="actlist">{actions.data.map((a) => (
            <li key={a.id} className={a.completed_at ? 'done' : a.due_on < today ? 'late' : ''}>
              <span className="tick" aria-hidden="true" />
              <span>{a.body_snapshot}<br /><span className="small muted">Due {label(a.due_on)} · {a.completed_at ? 'Done' : a.due_on < today ? 'Overdue' : 'Open'}</span></span>
            </li>
          ))}</ul>
        </section>
      ) : null}

      {!client.archived_at ? (
        <>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Programme</h2>
            {assignments.data?.length ? (
              <ul>{assignments.data.map((a) => <li key={a.id}>{vName(a.programme_versions)} · from {label(a.starts_on)}{a.ends_on ? ` to ${label(a.ends_on)}` : ' (current)'}</li>)}</ul>
            ) : <p className="muted">No programme yet.</p>}
            <AssignForm ws={ws} clientId={id} today={today}
              versions={(versions.data ?? []).map((v) => ({ id: v.id, label: vName(v) }))} />
          </section>
          <section className="card" id="plan">
            <div className="spread"><h2 style={{ marginTop: 0 }}>Weekly plan</h2>{plan.length ? <Link className="small" href={`/coach/${ws}/calendar?client=${id}`}>Open in calendar</Link> : null}</div>
            {!openAssignment || !planSessions?.length ? <p className="muted">Assign a programme first, then plan which day each session falls on.</p> : (
              <>
                <p className="small">{plan.length ? <>Planned: {plan.map((r) => `${sName(r.session_id)} ${DAYS[r.weekday - 1]} ${r.local_time.slice(0, 5)}${r.valid_from > today ? ` (from ${label(r.valid_from)})` : ''}`).join(' · ')}</> : 'No days planned yet. Sessions show on the calendar and on their Train page once planned.'}</p>
                <ScheduleForm key={planKey} ws={ws} clientId={id} today={today} sessions={planSessions} current={plan.map((r) => ({ session: r.session_id, weekday: r.weekday, time: r.local_time.slice(0, 5) }))} />
              </>
            )}
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Phase</h2>
            <p className="small">A phase sets the goal that weekly weight changes are compared with in reviews. Only you see these comparisons.</p>
            {phases.data?.length ? (
              <ul>{phases.data.map((p) => (
                <li key={p.id}><strong>{p.name}</strong> · {GOAL[p.goal]}{p.planned_rate_pct ? `, ${Number(p.planned_rate_pct).toFixed(2)}% a week` : ''}
                  {p.baseline_kg ? `, from ${formatMetric('weight', Number(p.baseline_kg), workspace.units)}` : ''} · {label(p.starts_on)}{p.ends_on ? ` to ${label(p.ends_on)}` : ' onwards (current)'}</li>
              ))}</ul>
            ) : <p className="muted">No phase yet.</p>}
            {openPhase ? <EndPhaseButton ws={ws} clientId={id} today={today} /> : null}
            <PhaseForm ws={ws} clientId={id} today={today} units={workspace.units} hasOpen={!!openPhase} />
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Daily targets</h2>
            <p className="small">Targets apply from the date you choose. Earlier days keep the target they had.</p>
            <TargetForm ws={ws} clientId={id} metric="steps" label="Steps" current={t('steps') ? Number(t('steps')!.target) : null} today={today} />
            <TargetForm ws={ws} clientId={id} metric="sleep_hours" label="Sleep hours" current={t('sleep_hours') ? Number(t('sleep_hours')!.target) : null} today={today} />
          </section>
        </>
      ) : null}
      <section className="card noprint">
        <h2 style={{ marginTop: 0 }}>Account</h2>
        <ArchiveButton ws={ws} clientId={id} archived={!!client.archived_at} />
      </section>
      <section className="card noprint">
        <h2 style={{ marginTop: 0 }}>Their data</h2>
        <p><a className="btn small secondary" href={`/coach/${ws}/clients/${id}/export`} download>Download their data</a></p>
        {client.archived_at ? <EraseClient ws={ws} clientId={id} name={client.display_name} />
          : <p className="small muted">To erase a client's data, archive them first.</p>}
      </section>
    </>
  )
}
