import { formatMetric } from '@/lib/domain/units'
import { TargetForm, PhaseForm, EndPhaseButton } from '../ClientControls'
import { label, type Ctx } from './ctx'

const AIM: Record<string, string> = { lose: 'Lose', gain: 'Gain', maintain: 'Maintain' }

export async function GoalsTab({ supabase, ws, id, client, today, units }: Ctx) {
  const [targets, phases, actions] = await Promise.all([
    supabase.from('client_targets').select('metric_key, target, starts_on').eq('client_id', id).is('ends_on', null),
    supabase.from('client_phases').select('id, name, goal, starts_on, ends_on, planned_rate_pct, baseline_kg').eq('client_id', id).order('starts_on', { ascending: false }).limit(10),
    supabase.from('client_actions').select('id, body_snapshot, due_on, completed_at').eq('client_id', id).order('due_on', { ascending: false }).limit(20),
  ])
  const t = (k: string) => targets.data?.find((x) => x.metric_key === k)
  const openPhase = phases.data?.find((p) => !p.ends_on) ?? null
  const live = !client.archived_at
  return (
    <div className="tabgrid">
      <div className="stack">
        <section className="card panel">
          <div className="panelbar"><h2>Phase</h2><span className="small muted">Weekly weight changes are compared with the current phase in reviews. Only you see this.</span></div>
          {phases.data?.length ? (
            <ul className="rowlist">{phases.data.map((p) => (
              <li key={p.id}>
                <span><strong>{p.name}</strong><span className="small muted"> · {AIM[p.goal]}{p.planned_rate_pct ? `, ${Number(p.planned_rate_pct).toFixed(2)}% a week` : ''}{p.baseline_kg ? `, from ${formatMetric('weight', Number(p.baseline_kg), units)}` : ''}</span></span>
                <span className="small muted">{label(p.starts_on)}{p.ends_on ? ` to ${label(p.ends_on)}` : ' onwards'}{!p.ends_on ? <> <span className="sbadge reviewed">Current</span></> : null}</span>
              </li>
            ))}</ul>
          ) : <p className="panelempty">No phase yet.</p>}
          {live ? <div className="panelbody">{openPhase ? <EndPhaseButton ws={ws} clientId={id} today={today} /> : null}<PhaseForm ws={ws} clientId={id} today={today} units={units} hasOpen={!!openPhase} /></div> : null}
        </section>
        <section className="card panel">
          <div className="panelbar"><h2>Actions</h2><span className="small muted">From your check-in replies</span></div>
          {actions.data?.length ? (
            <ul className="actlist panelbody">{actions.data.map((a) => (
              <li key={a.id} className={a.completed_at ? 'done' : a.due_on < today ? 'late' : ''}>
                <span className="tick" aria-hidden="true" />
                <span>{a.body_snapshot}<br /><span className="small muted">Due {label(a.due_on)} · {a.completed_at ? 'Done' : a.due_on < today ? 'Overdue' : 'Open'}</span></span>
              </li>
            ))}</ul>
          ) : <p className="panelempty">No actions yet. Add them when you reply to a check-in.</p>}
        </section>
      </div>
      <div className="stack">
        {live ? (
          <section className="card panel">
            <div className="panelbar"><h2>Daily targets</h2></div>
            <div className="panelbody">
              <p className="small muted">Targets apply from the date you choose. Earlier days keep the target they had.</p>
              <TargetForm ws={ws} clientId={id} metric="steps" label="Steps" current={t('steps') ? Number(t('steps')!.target) : null} today={today} />
              <TargetForm ws={ws} clientId={id} metric="sleep_hours" label="Sleep hours" current={t('sleep_hours') ? Number(t('sleep_hours')!.target) : null} today={today} />
            </div>
          </section>
        ) : null}
      </div>
    </div>
  )
}
