import { loadHabits, lockedText } from '@/lib/app/habit-data'
import { HabitWeek } from '@/components/HabitWeek'
import { HabitControl } from '@/components/HabitControl'
import { TIERS, ruleText } from '@/lib/app/habits'
import Link from 'next/link'
import { loadMyClient, isoDate } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { fromKg, weightUnit } from '@/lib/domain/units'
import { MetricDay, type MetricRow } from './MetricDay'
import { greeting } from '@/lib/app/dashboard'
import { nextSession } from '@/lib/app/plan'
import { Icon } from '@/components/Icon'
import { ActionTicks } from '@/components/ActionTicks'
import { Photo } from '@/components/Photo'

export const dynamic = 'force-dynamic'

const fmt = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

export default async function ClientToday({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ date?: string }> }) {
  const { ws } = await params
  const { date: asked } = await searchParams
  const { supabase, workspace, today, client } = await loadMyClient(ws)
  const earliest = addDays(today, -30)
  const date = asked && isoDate.safeParse(asked).success && asked <= today && asked >= earliest ? asked : today
  const lastWeek = addDays(weekStart(today), -7)

  const thisWeek = weekStart(today)
  const [defs, settings, obs, targets, lastCheckin, unread, recent, trained, actions, intake, habits, plan, lastWorkout, todayPlan] = await Promise.all([
    supabase.from('metric_definitions').select('key, label, unit, min_value, max_value, step').order('key'),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', client.id),
    supabase.from('metric_observations').select('metric_key, value, version').eq('client_id', client.id).eq('local_date', date),
    supabase.from('client_targets').select('metric_key, target').eq('client_id', client.id).lte('starts_on', date).or(`ends_on.is.null,ends_on.gte.${date}`),
    supabase.from('weekly_checkins').select('id').eq('client_id', client.id).eq('week_start', lastWeek).maybeSingle(),
    supabase.from('checkin_reviews').select('checkin_id').is('acknowledged_at', null).limit(5),
    supabase.from('metric_observations').select('local_date').eq('client_id', client.id).gte('local_date', addDays(today, -6)).lte('local_date', today).limit(500),
    supabase.from('workout_logs').select('id', { count: 'exact', head: true }).eq('client_id', client.id).gte('local_date', thisWeek),
    // Open actions, plus ones finished in the last week so a tick doesn't vanish straight away.
    supabase.from('client_actions').select('id, body_snapshot, due_on, completed_at').eq('client_id', client.id)
      .or(`completed_at.is.null,completed_at.gte.${addDays(today, -7)}`).order('due_on').limit(10),
    supabase.from('intake_submissions').select('id').eq('client_id', client.id).maybeSingle(),
    loadHabits(supabase, client.id, today),
    // Today's programme, so Home can open the next session directly.
    supabase.from('programme_assignments').select('version_id, programme_versions(programme_sessions(id, name, position, session_exercises(count)))')
      .eq('client_id', client.id).lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`).order('starts_on', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('workout_logs').select('session_id, version_id, local_date').eq('client_id', client.id)
      .order('local_date', { ascending: false }).order('completed_at', { ascending: false }).limit(1).maybeSingle(),
    // A session the coach planned for today on the calendar comes first.
    supabase.rpc('calendar_sessions', { ws, client: client.id, from_d: today, to_d: today }),
  ])
  if (defs.error || settings.error || obs.error) throw new Error('load_failed')

  const off = new Set((settings.data ?? []).filter((s) => !s.enabled).map((s) => s.metric_key))
  const order = ['weight', 'steps', 'sleep_hours', 'energy', 'hunger']
  const rows: MetricRow[] = (defs.data ?? [])
    .filter((d) => !off.has(d.key))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    .map((d) => {
      const o = obs.data?.find((x) => x.metric_key === d.key)
      const t = targets.data?.find((x) => x.metric_key === d.key)
      const isW = d.key === 'weight'
      const conv = (v: number) => (isW ? fromKg(v, workspace.units) : v)
      return {
        key: d.key, label: d.label, unit: isW ? weightUnit(workspace.units) : d.unit === '1–5' || d.unit === 'steps' ? '' : d.unit ?? '',
        min: conv(Number(d.min_value)), max: conv(Number(d.max_value)), step: Number(d.step),
        value: o ? conv(Number(o.value)) : null, version: o?.version ?? null, target: t ? Number(t.target) : null,
      }
    })

  type PlanSessions = { programme_sessions: { id: string; name: string; position: number; session_exercises: { count: number }[] }[] } | null
  const planSessions = [...((plan.data?.programme_versions as unknown as PlanSessions)?.programme_sessions ?? [])].sort((a, b) => a.position - b.position)
  const last = lastWorkout.data
  const doneToday = last && last.local_date === today ? planSessions.find((x) => x.id === last.session_id) ?? null : null
  const plannedToday = ((todayPlan.data ?? []) as { session_id: string; local_time: string }[])
    .map((p) => ({ s: planSessions.find((x) => x.id === p.session_id), time: p.local_time.slice(0, 5) }))
    .find((p) => p.s && p.s.id !== doneToday?.id) ?? null
  const next = plannedToday?.s ?? nextSession(planSessions, last && last.version_id === plan.data?.version_id ? last.session_id : null)
  const archived = !!client.archived_at
  const days7 = new Set((recent.data ?? []).map((r) => r.local_date)).size
  const first = client.display_name.split(/\s+/)[0]
  return (
    <>
      <section className="hero withphoto rise" style={{ marginBottom: 16 }}>
        <Photo k="clientToday" className="herophoto" priority sizes="(min-width: 640px) 640px, 100vw" position="50% 45%" />
        <div>
          <p className="eyebrow">{fmt(date)}</p>
          <h1>{date === today ? `${greeting(new Date(), workspace.time_zone)}, ${first}` : 'Looking back'}</h1>
          <p className="herosub">{days7 >= 5 ? 'Great consistency this week. Keep it going.' : 'Small entries every day add up. Log what you can.'}</p>
        </div>
        <div className="stats3" aria-label="Your week">
          <div className="stat"><b>{days7}/7</b><span>Days logged</span><span className="ring" style={{ ['--p' as string]: Math.round((days7 / 7) * 100) }}><i /></span></div>
          <div className="stat"><b>{trained.count ?? 0}</b><span>Workouts this week</span></div>
          <div className="stat"><b>{lastCheckin.data ? <Icon name="check" size={22} /> : '–'}</b><span>{lastCheckin.data ? 'Check-in sent' : 'Check-in due'}</span></div>
        </div>
      </section>
      {archived ? <p className="card notice">Your coach has paused your account. You can still see your history.</p> : null}
      {!intake.data && !archived ? (
        <Link href={`/c/${ws}/intake`} className="card notice intakecta" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
          <strong>Tell your coach about you.</strong> <span className="muted">A few quick starting questions, about two minutes.</span>
        </Link>
      ) : null}
      {unread.data?.length ? (
        <Link href={`/c/${ws}/checkin`} className="card notice" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
          <strong>Your coach sent feedback.</strong> <span className="muted">Tap to read it.</span>
        </Link>
      ) : null}
      {!lastCheckin.data && !archived ? (
        <Link href={`/c/${ws}/checkin`} className="card notice" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
          <strong>Last week's check-in is ready.</strong> <span className="muted">It takes about a minute.</span>
        </Link>
      ) : null}

      {next && !archived ? (
        <Link href={`/c/${ws}/train?session=${next.id}`} className="card nextsession withcover" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
          <span className="nscover" aria-hidden="true"><Photo k="strength" sizes="96px" /></span>
          <span className="eyebrow">{plannedToday ? `Planned for today at ${plannedToday.time}` : doneToday ? `Done today: ${doneToday.name}` : 'Next session'}</span>
          <strong>{doneToday && !plannedToday ? `Up next: ${next.name}` : next.name}</strong>{' '}
          <span className="muted">{next.session_exercises[0]?.count ?? 0} exercises · {doneToday && !plannedToday ? 'open when you are ready' : 'tap to start'}</span>
        </Link>
      ) : null}

      {actions.data?.length ? (
        <section className="card">
          <div className="spread"><h2 style={{ margin: 0 }}>Actions from your coach</h2><span className="pill">{actions.data.filter((a) => a.completed_at).length} of {actions.data.length} done</span></div>
          <ActionTicks ws={ws} items={actions.data} today={today} readOnly={archived} />
        </section>
      ) : null}

      {habits.length ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Your habits</h2>
          <div className="habitlist">{habits.map((h) => (
            <div key={h.id} className="habitrow">
              <span><strong>{h.name}</strong> <span className="small muted">{TIERS.find((t) => t.k === h.tier)?.label}</span></span>
              {h.cue ? <span className="small">{h.cue}</span> : null}
              <span className="small muted">{ruleText(h.rule)}</span>
              <HabitWeek markers={h.week.markers} rule={h.rule} done={h.week.done} due={h.week.due} />
              {h.starts_on > today ? <span className="small muted">Starts {new Date(h.starts_on + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })}.</span>
                : h.paused ? <span className="small muted">Paused by your coach for now.</span>
                : h.locked ? <span className="small"><span className="pill warn">Locked</span> {lockedText(habits, today)}</span>
                : h.linked ? <span className="small muted">Fills in from your {h.linked === 'steps' ? 'steps' : 'sleep'}.</span>
                : archived ? null : <HabitControl ws={ws} assignment={h.id} date={today} rule={h.rule} value={h.todayValue} name={h.name} />}
            </div>
          ))}</div>
        </section>
      ) : null}

      <nav className="spread noprint" aria-label="Choose a day">
        {date > earliest ? <Link className="link" href={`/c/${ws}?date=${addDays(date, -1)}`}>← Previous day</Link> : <span />}
        {date < today ? <Link className="link" href={date === addDays(today, -1) ? `/c/${ws}` : `/c/${ws}?date=${addDays(date, 1)}`}>Next day →</Link> : null}
      </nav>
      <p className="small">Fill in what you have. Leave anything you didn't measure empty.</p>
      <MetricDay key={date} ws={ws} date={date} rows={rows} readOnly={archived} />
    </>
  )
}
