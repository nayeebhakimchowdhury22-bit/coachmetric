import Link from 'next/link'
import { addDays, weekStart } from '@/lib/domain/dates'
import { DAYS } from '@/lib/app/calendar'
import { Series } from '@/components/charts/Series'
import { AssignForm } from '../ClientControls'
import { ScheduleForm } from '../ScheduleForm'
import { aiOn } from '@/lib/ai/server'
import { TrainingInsights } from '@/components/ai/TrainingInsights'
import { label, dayLabel, type Ctx } from './ctx'

const WEEKS = 12

export async function TrainingTab({ supabase, ws, id, client, row, today }: Ctx) {
  const to = weekStart(today), from = addDays(to, -7 * (WEEKS - 1))
  const [ai, weekly, assignments, versions, rules, recent] = await Promise.all([
    aiOn(supabase, ws),
    supabase.rpc('training_weekly', { client: id, from_week: from, to_week: to }),
    supabase.from('programme_assignments').select('id, version_id, starts_on, ends_on, programme_versions(version, programmes(name))').eq('client_id', id).order('starts_on', { ascending: false }).limit(5),
    supabase.from('programme_versions').select('id, version, programmes!inner(name, archived_at)').eq('workspace_id', ws).not('published_at', 'is', null).is('programmes.archived_at', null).order('created_at', { ascending: false }).limit(50),
    supabase.from('session_rules').select('session_id, weekday, local_time, valid_from, valid_to').eq('client_id', id).or(`valid_to.is.null,valid_to.gte.${today}`).order('valid_from').order('weekday').order('local_time').limit(50),
    supabase.from('workout_logs').select('id, local_date, completed_at, programme_sessions(name)').eq('client_id', id).order('local_date', { ascending: false }).order('completed_at', { ascending: false }).limit(10),
  ])
  const open = assignments.data?.find((a) => a.ends_on === null) ?? null
  const { data: planSessions } = open ? await supabase.from('programme_sessions').select('id, name').eq('version_id', open.version_id).order('position') : { data: null }
  const plan = (rules.data ?? []).filter((r) => r.valid_to === null).sort((a, b) => a.weekday - b.weekday || a.local_time.localeCompare(b.local_time))
  const planKey = plan.map((r) => `${r.session_id}${r.weekday}${r.local_time}${r.valid_from}`).join('|') || 'new'
  const sName = (sid: string) => planSessions?.find((x) => x.id === sid)?.name ?? 'Session'
  const vName = (v: unknown) => { const x = v as { version: number; programmes: { name: string } } | null; return x ? `${x.programmes.name} (v${x.version})` : '' }
  type TW = { week_start: string; planned: number | null; completed: number }
  const tw = (weekly.data ?? []) as TW[]
  const points = Array.from({ length: WEEKS }, (_, i) => {
    const wk = addDays(from, 7 * i), r = tw.find((x) => x.week_start === wk)
    // Weeks before they joined have no figure at all; from then on a week without a workout is a real 0.
    return { k: wk, v: addDays(wk, 6) < row.joined ? null : r ? r.completed : 0, t: r?.planned ?? null }
  })
  const live = !client.archived_at

  return (
    <div className="tabgrid">
      <div className="stack">
        <section className="card panel">
          <div className="panelbar"><h2>Workouts each week</h2><span className="small muted">Last {WEEKS} weeks</span></div>
          <div className="chartbox">
            <Series name="Workouts" unit="workouts" dp={0} points={points} step="week" kind="bar" agg="sum" targetName="Sessions in their programme" periodName={`over the last ${WEEKS} weeks`}
              empty="No workouts logged in the last 12 weeks." />
          </div>
        </section>
        {live ? (
          <section className="card panel" id="plan">
            <div className="panelbar"><h2>Weekly plan</h2>{plan.length ? <Link className="small" href={`/coach/${ws}/calendar?client=${id}`}>Open in calendar</Link> : null}</div>
            <div className="panelbody">
              {!open || !planSessions?.length ? <p className="small muted">Assign a programme first, then plan which day each session falls on.</p> : (
                <>
                  <p className="small">{plan.length ? <>Planned: {plan.map((r) => `${sName(r.session_id)} ${DAYS[r.weekday - 1]} ${r.local_time.slice(0, 5)}${r.valid_from > today ? ` (from ${label(r.valid_from)})` : ''}`).join(' · ')}</> : 'No days planned yet. Sessions show on the calendar and on their Train page once planned.'}</p>
                  <ScheduleForm key={planKey} ws={ws} clientId={id} today={today} sessions={planSessions} current={plan.map((r) => ({ session: r.session_id, weekday: r.weekday, time: r.local_time.slice(0, 5) }))} />
                </>
              )}
            </div>
          </section>
        ) : null}
      </div>
      <div className="stack">
        <section className="card panel" id="programme">
          <div className="panelbar"><h2>Programme</h2></div>
          {assignments.data?.length ? (
            <ul className="rowlist">{assignments.data.map((a) => (
              <li key={a.id}><span>{vName(a.programme_versions)}</span><span className="small muted">from {label(a.starts_on)}{a.ends_on ? ` to ${label(a.ends_on)}` : ''}{!a.ends_on ? <> <span className="sbadge reviewed">Current</span></> : null}</span></li>
            ))}</ul>
          ) : <p className="panelempty">No programme yet.</p>}
          {live ? <div className="panelbody"><AssignForm ws={ws} clientId={id} today={today} versions={(versions.data ?? []).map((v) => ({ id: v.id, label: vName(v) }))} /></div> : null}
        </section>
        {ai ? <TrainingInsights supabase={supabase} ws={ws} clientId={id} today={today} settings={ai} /> : null}
        <section className="card panel">
          <div className="panelbar"><h2>Recent workouts</h2></div>
          {!recent.data?.length ? <p className="panelempty">No workouts logged yet.</p> : (
            <ul className="rowlist">{recent.data.map((w) => (
              <li key={w.id}><span>{(w.programme_sessions as unknown as { name: string } | null)?.name ?? 'Workout'}</span><span className="small muted">{dayLabel(w.local_date)}</span></li>
            ))}</ul>
          )}
        </section>
      </div>
    </div>
  )
}
