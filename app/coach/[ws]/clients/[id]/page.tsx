import Link from 'next/link'
import { toQuestions, formatAnswer } from '@/lib/app/forms'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { loadProgress } from '@/lib/app/progress'
import { formatMetric } from '@/lib/domain/units'
import { ProgressTables } from '@/components/Progress'
import { AssignForm, ArchiveButton, TargetForm, PhaseForm, EndPhaseButton } from './ClientControls'
import { WeightTrend } from '@/components/WeightTrend'
import { EraseClient } from '@/components/PrivacyRequests'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function ClientDetail({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const { supabase, workspace, today } = await loadCoach(ws)
  const { data: client } = await supabase.from('client_profiles').select('id, display_name, archived_at, created_at').eq('workspace_id', ws).eq('id', id).maybeSingle()
  if (!client) notFound()

  const [progress, targets, assignments, versions, checkins, settings, actions, intake, phases, weights] = await Promise.all([
    loadProgress(supabase, id, today, 6),
    supabase.from('client_targets').select('metric_key, target, starts_on').eq('client_id', id).is('ends_on', null),
    supabase.from('programme_assignments').select('id, starts_on, ends_on, programme_versions(version, programmes(name))').eq('client_id', id).order('starts_on', { ascending: false }).limit(5),
    supabase.from('programme_versions').select('id, version, programmes!inner(name, archived_at)').eq('workspace_id', ws).not('published_at', 'is', null).is('programmes.archived_at', null).order('created_at', { ascending: false }).limit(50),
    supabase.from('weekly_checkins').select('id, week_start, checkin_reviews(reviewed_at, acknowledged_at)').eq('client_id', id).order('week_start', { ascending: false }).limit(6),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', id),
    supabase.from('client_actions').select('id, body_snapshot, due_on, completed_at').eq('client_id', id).order('due_on', { ascending: false }).limit(8),
    supabase.from('intake_submissions').select('questionnaire_id, submitted_at, intake_answers(question_key, option_key, option_keys, num_value)').eq('client_id', id).maybeSingle(),
    supabase.from('client_phases').select('id, name, goal, starts_on, ends_on, planned_rate_pct, baseline_kg').eq('client_id', id).order('starts_on', { ascending: false }).limit(10),
    supabase.from('metric_observations').select('local_date, value').eq('client_id', id).eq('metric_key', 'weight').order('local_date').limit(800),
  ])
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
      <p className="small noprint"><Link href={`/coach/${ws}/clients`}>← Clients</Link></p>
      <div className="spread">
        <h1>{client.display_name}</h1>
        <Link className="btn small secondary noprint" href={`/coach/${ws}/clients/${id}/report`}>Print report</Link>
      </div>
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

      <section className="card">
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
