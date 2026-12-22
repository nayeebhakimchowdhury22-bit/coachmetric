import Link from 'next/link'
import { addDays, weekStart } from '@/lib/domain/dates'
import { DAYS } from '@/lib/app/calendar'
import { Series } from '@/components/charts/Series'
import { AssignForm } from '../ClientControls'
import { ScheduleForm } from '../ScheduleForm'
import { aiOn } from '@/lib/ai/server'
import { TrainingInsights } from '@/components/ai/TrainingInsights'
import { loadDays } from '@/lib/app/plan-data'
import { dateOf, endOf, weekOn, PHASE_LABEL } from '@/lib/app/weekly'
import { label, dayLabel, type Ctx } from './ctx'

const WEEKS = 12

export async function TrainingTab({ supabase, ws, id, client, row, today }: Ctx) {
  const to = weekStart(today), from = addDays(to, -7 * (WEEKS - 1))
  const [ai, weekly, assignments, versions, rules, recent] = await Promise.all([
    aiOn(supabase, ws),
    supabase.rpc('training_weekly', { client: id, from_week: from, to_week: to }),
    supabase.from('programme_assignments').select('id, version_id, starts_on, ends_on, programme_versions(version, weeks, programmes(id, name))').eq('client_id', id).order('starts_on', { ascending: false }).order('created_at', { ascending: false }).limit(5),
    supabase.from('programme_versions').select('id, version, weeks, programmes!inner(name, archived_at)').eq('workspace_id', ws).not('published_at', 'is', null).is('programmes.archived_at', null).order('created_at', { ascending: false }).limit(50),
    supabase.from('session_rules').select('session_id, weekday, local_time, valid_from, valid_to').eq('client_id', id).or(`valid_to.is.null,valid_to.gte.${today}`).order('valid_from').order('weekday').order('local_time').limit(50),
    supabase.from('workout_logs').select('id, local_date, completed_at, programme_sessions(name)').eq('client_id', id).order('local_date', { ascending: false }).order('completed_at', { ascending: false }).limit(10),
  ])
  const open = assignments.data?.find((a) => a.ends_on === null) ?? null
  const weeks = (open?.programme_versions as unknown as { weeks: number | null } | null)?.weeks ?? null
  const [{ data: planSessions }, days] = open ? await Promise.all([
    supabase.from('programme_sessions').select('id, name').eq('version_id', open.version_id).order('position'),
    weeks ? loadDays(supabase, open.version_id) : Promise.resolve([]),
  ]) : [{ data: null }, []]
  const plan = (rules.data ?? []).filter((r) => r.valid_to === null).sort((a, b) => a.weekday - b.weekday || a.local_time.localeCompare(b.local_time))
  // A scheduled programme: where the client is now, and that week's sessions with their dates.
  const now = weeks && open ? weekOn(open.starts_on, today, weeks) : null
  const thisWeek = now ? days.filter((d) => d.week === now.week) : []
  const progHref = open ? `/coach/${ws}/programmes/${(open.programme_versions as unknown as { programmes: { id: string } }).programmes.id}/preview${now ? `?week=${now.week}` : ''}` : ''
  const planned = (rules.data ?? []).length
  // The form starts from this week's days, at the times already on the calendar.
  const timeOf = (sid: string) => rules.data?.find((r) => r.session_id === sid)?.local_time.slice(0, 5) ?? '07:00'
  const current = plan.length || !now ? plan.map((r) => ({ session: r.session_id, weekday: r.weekday, time: r.local_time.slice(0, 5) }))
    : thisWeek.map((d) => ({ session: d.session_id, weekday: ((new Date(`${dateOf(open!.starts_on, d.week, d.day)}T00:00:00Z`).getUTCDay() + 6) % 7) + 1, time: timeOf(d.session_id) }))
  const planKey = (plan.length ? '' : `w${now?.week ?? 0}`) + plan.map((r) => `${r.session_id}${r.weekday}${r.local_time}${r.valid_from}`).join('|') || 'new'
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
            <div className="panelbar"><h2>Weekly plan</h2>{planned ? <Link className="small" href={`/coach/${ws}/calendar?client=${id}`}>Open in calendar</Link> : null}</div>
            <div className="panelbody">
              {!open || !planSessions?.length ? <p className="small muted">Assign a programme first, then plan which day each session falls on.</p> : (
                <>
                  {now ? (
                    <div className="tw-now">
                      <p><strong>{now.state === 'after' ? 'Programme finished' : now.state === 'before' ? `Starts ${label(open.starts_on)}` : `Week ${now.week} of ${weeks}`}</strong>{thisWeek[0] && now.state !== 'after' ? ` · ${PHASE_LABEL[thisWeek[0].phase]}` : ''} · ends {label(endOf(open.starts_on, weeks!))} · <Link href={progHref}>See the week</Link></p>
                      {now.state === 'after' ? <p className="small muted">They keep the last week&apos;s numbers until you assign the next programme.</p>
                        : plan.length ? null : <ul className="rowlist">{thisWeek.map((d) => <li key={d.day}><span>{sName(d.session_id)}</span><span className="small muted">{dayLabel(dateOf(open.starts_on, d.week, d.day))}</span></li>)}</ul>}
                    </div>
                  ) : null}
                  {now && !plan.length ? (
                    <details className="tw-change"><summary>Use the same days every week instead</summary>
                      <p className="small">This replaces the programme&apos;s own days from the date you pick. Sets and reps still change week by week. To move a single session, use the calendar.</p>
                      <ScheduleForm key={planKey} ws={ws} clientId={id} today={today} sessions={planSessions} current={current} />
                    </details>
                  ) : <><p className="small">{plan.length ? <>Planned: {plan.map((r) => `${sName(r.session_id)} ${DAYS[r.weekday - 1]} ${r.local_time.slice(0, 5)}${r.valid_from > today ? ` (from ${label(r.valid_from)})` : ''}`).join(' · ')}</> : 'No days planned yet. Sessions show on the calendar and on their Train page once planned.'}</p>
                  <ScheduleForm key={planKey} ws={ws} clientId={id} today={today} sessions={planSessions} current={current} /></>}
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
          {live ? <div className="panelbody"><p className="small"><Link href={`/coach/${ws}/programmes/templates`}>Browse programme templates</Link></p><AssignForm ws={ws} clientId={id} today={today} versions={(versions.data ?? []).map((v) => ({ id: v.id, label: vName(v), weeks: v.weeks }))} /></div> : null}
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
