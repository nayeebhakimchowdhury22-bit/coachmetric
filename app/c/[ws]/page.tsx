import { loadHabits, lockedText } from '@/lib/app/habit-data'
import { HabitWeek } from '@/components/HabitWeek'
import { HabitControl } from '@/components/HabitControl'
import { TIERS, ruleText } from '@/lib/app/habits'
import Link from 'next/link'
import { loadMyClient, isoDate } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { MetricDay } from './MetricDay'
import { loadDailyCheckin } from '@/lib/app/daily-checkin'
import { DayPicker } from '@/components/client/DayPicker'
import { TaskRow } from '@/components/client/TaskRow'
import { myThread } from '@/lib/app/message-data'
import { PhotoPicker, type DayPhoto } from '@/components/client/PhotoPicker'
import { greeting } from '@/lib/app/dashboard'
import { nextSession } from '@/lib/app/plan'
import { Icon } from '@/components/Icon'
import { ActionTicks } from '@/components/ActionTicks'
import { Photo } from '@/components/Photo'
import '@/app/wearables.css'
import { loadAutofill } from '@/lib/wearables/autofill'
import { Autofill } from '@/components/wearables/Autofill'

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
  const [daily, dayPhotos, lastCheckin, unread, recent, trained, actions, intake, habits, plan, lastWorkout, todayPlan, thread] = await Promise.all([
    loadDailyCheckin(supabase, client.id, workspace.units, today, date),
    supabase.from('progress_photos').select('id, pose').eq('client_id', client.id).eq('local_date', date),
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
    myThread(supabase, ws),
  ])
  const newMsgs = thread?.unread ?? 0
  const rows = daily.rows
  // Connected devices: what they recorded for this day, offered for the client to confirm.
  const autofill = await loadAutofill(supabase, ws, client.id, date, workspace.units, rows).catch(() => null)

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
  const isToday = date === today
  const dayName = isToday ? 'Today' : new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
  return (
    <div className="ctoday">
      <section className="hero withphoto chero rise">
        <Photo k="clientToday" className="herophoto" priority sizes="(min-width: 768px) 1200px, 100vw" position="50% 45%" />
        <div>
          <p className="eyebrow">{fmt(date)}</p>
          <h1>{isToday ? `${greeting(new Date(), workspace.time_zone)}, ${first}` : 'Looking back'}</h1>
          <p className="herosub">{days7 >= 5 ? 'Great consistency this week. Keep it going.' : 'Small entries every day add up. Log what you can.'}</p>
          {isToday && !archived ? (
            <div className="heroacts">
              <a className="btn light" href="#daily" data-magnetic>Log today</a>
              {next ? <Link className="btn ghostlight" href={`/c/${ws}/train?session=${next.id}`} data-magnetic>Start {next.name}</Link> : null}
            </div>
          ) : null}
        </div>
        <div className="stats3" aria-label="Your week">
          <div className="stat" data-tilt="10"><b>{days7}/7</b><span>Days logged</span><span className="ring" style={{ ['--p' as string]: Math.round((days7 / 7) * 100) }}><i /></span></div>
          <div className="stat" data-tilt="10"><b>{trained.count ?? 0}</b><span>Workouts this week</span></div>
          {lastCheckin.data || archived
            ? <div className="stat" data-tilt="10"><b>{lastCheckin.data ? <Icon name="check" size={22} /> : '–'}</b><span>{lastCheckin.data ? 'Check-in sent' : 'Weekly check-in'}</span></div>
            : <Link className="stat statlink" href={`/c/${ws}/checkin`} data-tilt="10"><b>Due</b><span>Weekly check-in</span></Link>}
        </div>
      </section>
      {archived ? <p className="card notice">Your coach has paused your account. You can still see your history.</p> : null}

      {/* Desktop: the daily check-in on the left, to-dos and the rest beside it. Phones: one column, to-dos first. */}
      <div className="cgrid">
        <div className="cmain">
          <section className="card dailycard" id="daily" aria-labelledby="daily-h">
            <div className="dailytop">
              <div>
                <h2 id="daily-h">Daily log</h2>
                <p className="small muted">{isToday ? 'Fill in what you have. Leave anything you didn\'t measure empty.' : `${dayName}. You can fill in or fix the last 30 days.`}</p>
              </div>
            </div>
            <DayPicker base={`/c/${ws}`} days={daily.strip} selected={date} today={today} />
            <nav className="spread noprint daynav" aria-label="Choose a day">
              {date > earliest ? <Link className="link small" href={`/c/${ws}?date=${addDays(date, -1)}#daily`}>← Previous day</Link> : <span />}
              {date < today ? <Link className="link small" href={date === addDays(today, -1) ? `/c/${ws}#daily` : `/c/${ws}?date=${addDays(date, 1)}#daily`}>Next day →</Link> : null}
            </nav>
            {autofill ? <Autofill key={`af-${date}`} ws={ws} date={date} data={autofill} stepTarget={rows.find((r) => r.key === 'steps')?.target ?? null} readOnly={archived} devicesHref={`/c/${ws}/devices`} /> : null}
            <MetricDay key={`${date}:${rows.map((r) => (r.source ? `${r.source}${r.version}` : '')).join(',')}`} ws={ws} date={date} rows={rows} readOnly={archived} />
            <div className="dayphotos">
              <div className="spread"><h3>Progress photos <span className="small muted">optional</span></h3><Link className="link small" href={`/c/${ws}/photos`}>All photos</Link></div>
              <p className="small muted" style={{ margin: '0 0 8px' }}>Only you and your coach can see them. Same light and spot each time makes changes easier to see.</p>
              <PhotoPicker key={date} ws={ws} date={date} photos={(dayPhotos.data ?? []) as DayPhoto[]} readOnly={archived} />
            </div>
          </section>

        </div>
        <div className="cside">
          {(!intake.data && !archived) || unread.data?.length || newMsgs || (!lastCheckin.data && !archived) ? (
            <div className="tasklist" aria-label="To do">
              {!intake.data && !archived ? <TaskRow href={`/c/${ws}/intake`} icon="edit" className="intakecta" title="Tell your coach about you." sub="A few quick starting questions, about two minutes." /> : null}
              {newMsgs ? <TaskRow href={`/c/${ws}/messages`} icon="message" tone="em" title={newMsgs === 1 ? 'New message from your coach.' : `${newMsgs} new messages from your coach.`} sub="Tap to read." /> : null}
              {unread.data?.length ? <TaskRow href={`/c/${ws}/checkin`} icon="mail" tone="em" title="Your coach sent feedback." sub="Tap to read it." /> : null}
              {!lastCheckin.data && !archived ? <TaskRow href={`/c/${ws}/checkin`} icon="clipboard" title="Last week's check-in is ready." sub="It takes about a minute." /> : null}
            </div>
          ) : null}

          {next && !archived ? (
            <Link href={`/c/${ws}/train?session=${next.id}`} className="card nextsession withcover" data-tilt="4" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
              <span className="nscover" aria-hidden="true"><Photo k="strength" sizes="96px" /></span>
              <span className="eyebrow">{plannedToday ? `Planned for today at ${plannedToday.time}` : doneToday ? `Done today: ${doneToday.name}` : 'Next session'}</span>
              <strong>{doneToday && !plannedToday ? `Up next: ${next.name}` : next.name}</strong>{' '}
              <span className="muted">{next.session_exercises[0]?.count ?? 0} exercises · {doneToday && !plannedToday ? 'open when you are ready' : 'tap to start'}</span>
              <span className="nsgo" aria-hidden="true"><Icon name="chevron" size={18} /></span>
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
        </div>
      </div>
    </div>
  )
}
