import { loadHabits, lockedText } from '@/lib/app/habit-data'
import { HabitWeek } from '@/components/HabitWeek'
import { HabitControl } from '@/components/HabitControl'
import { TIERS, ruleText } from '@/lib/app/habits'
import Link from 'next/link'
import { loadMyClient, isoDate } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { dayName as weekdayName, dueDate, openWeek } from '@/lib/app/checkin-day'
import { MetricDay } from './MetricDay'
import { loadDailyCheckin } from '@/lib/app/daily-checkin'
import { DayPicker } from '@/components/client/DayPicker'
import { TaskRow } from '@/components/client/TaskRow'
import { myThread } from '@/lib/app/message-data'
import { PhotoPicker, type DayPhoto } from '@/components/client/PhotoPicker'
import { nextSession } from '@/lib/app/plan'
import { Icon } from '@/components/Icon'
import { ActionTicks } from '@/components/ActionTicks'
import '@/app/wearables.css'
import { loadAutofill } from '@/lib/wearables/autofill'
import { Autofill } from '@/components/wearables/Autofill'
import { HeroAction, type Hero } from '@/components/client/HeroAction'
import { detailForDaily, hm } from '@/lib/app/metric-detail'

export const dynamic = 'force-dynamic'

const fmt = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

export default async function ClientToday({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ date?: string }> }) {
  const { ws } = await params
  const { date: asked } = await searchParams
  const { supabase, workspace, today, client } = await loadMyClient(ws)
  const earliest = addDays(today, -30)
  const date = asked && isoDate.safeParse(asked).success && asked <= today && asked >= earliest ? asked : today
  const ckDay = client.checkin_day as number
  const ckWeek = openWeek(today, ckDay), ckDue = dueDate(ckWeek, ckDay)

  const thisWeek = weekStart(today)
  const [daily, dayPhotos, lastCheckin, unread, recent, trained, actions, intake, habits, plan, lastWorkout, todayPlan, thread] = await Promise.all([
    loadDailyCheckin(supabase, client.id, workspace.units, today, date),
    supabase.from('progress_photos').select('id, pose').eq('client_id', client.id).eq('local_date', date),
    supabase.from('weekly_checkins').select('id').eq('client_id', client.id).eq('week_start', ckWeek).maybeSingle(),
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
      .eq('client_id', client.id).lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`).order('starts_on', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('workout_logs').select('session_id, version_id, local_date').eq('client_id', client.id)
      .order('local_date', { ascending: false }).order('completed_at', { ascending: false }).limit(1).maybeSingle(),
    // A session the coach planned for today on the calendar comes first.
    supabase.rpc('calendar_sessions', { ws, client: client.id, from_d: thisWeek, to_d: addDays(thisWeek, 6) }),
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
  const weekPlan = (todayPlan.data ?? []) as { session_id: string; local_time: string; local_date?: string }[]
  const plannedToday = weekPlan.filter((p) => !p.local_date || p.local_date === today)
    .map((p) => ({ s: planSessions.find((x) => x.id === p.session_id), time: p.local_time.slice(0, 5) }))
    .find((p) => p.s && p.s.id !== doneToday?.id) ?? null
  const next = plannedToday?.s ?? nextSession(planSessions, last && last.version_id === plan.data?.version_id ? last.session_id : null)
  const archived = !!client.archived_at
  const days7 = new Set((recent.data ?? []).map((r) => r.local_date)).size
  const first = client.display_name.split(/\s+/)[0]
  const isToday = date === today
  const dayName = isToday ? 'Today' : new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
  // Unread feedback that carries a video from the coach says so.
  const unreadIds = (unread.data ?? []).map((r) => r.checkin_id)
  const hasVideo = unreadIds.length ? !!(await supabase.from('checkin_videos').select('id').in('checkin_id', unreadIds).limit(1)).data?.length : false
  // The one thing to do now. Order: today's planned session, unread feedback, the weekly check-in, then the plan.
  const exCount = (x: { session_exercises: { count: number }[] }) => x.session_exercises[0]?.count ?? 0
  const laterThisWeek = weekPlan.filter((p) => p.local_date && p.local_date > today).sort((a, b) => a.local_date!.localeCompare(b.local_date!))[0]
  const laterName = laterThisWeek ? planSessions.find((x) => x.id === laterThisWeek.session_id)?.name : null
  const usesCalendar = weekPlan.length > 0
  const hero: Hero = archived ? { kind: 'none', eyebrow: 'Account paused', title: 'Your coach has paused your account', sub: 'You can still look back at everything you logged.', href: null, cta: null, icon: 'pause' }
    : plannedToday?.s ? { kind: 'start', eyebrow: `Planned for today · ${plannedToday.time}`, title: plannedToday.s.name, sub: `${exCount(plannedToday.s)} exercises. Log each set as you go.`, href: `/c/${ws}/train?session=${plannedToday.s.id}`, cta: 'Start workout', icon: 'dumbbell' }
    : unread.data?.length ? (hasVideo
      ? { kind: 'feedback', eyebrow: 'From your coach', title: 'Your coach sent you a video', sub: 'A video reply to your check-in, with what to focus on next.', href: `/c/${ws}/checkin`, cta: 'Watch video', icon: 'video' }
      : { kind: 'feedback', eyebrow: 'From your coach', title: 'Your feedback is ready', sub: 'Your coach replied to your check-in.', href: `/c/${ws}/checkin`, cta: 'Read feedback', icon: 'mail' })
    : !lastCheckin.data ? { kind: 'checkin', eyebrow: 'Weekly check-in', title: 'Your weekly check-in is ready', sub: `${ckDue === today ? 'Due today' : ckDue > today ? `Due on ${weekdayName(ckDay)}` : `Was due on ${weekdayName(ckDay)}`}. It takes about a minute.`, href: `/c/${ws}/checkin`, cta: 'Complete check-in', icon: 'clipboard' }
    : doneToday ? { kind: 'done', eyebrow: 'Done today', title: doneToday.name, sub: next ? `Next up: ${next.name}.` : 'Nice work.', href: `/c/${ws}/train`, cta: 'See your workout', icon: 'checkCircle' }
    : usesCalendar && !plannedToday ? { kind: 'rest', eyebrow: 'Rest day', title: 'Nothing planned today', sub: laterThisWeek && laterName ? `Next: ${laterName} on ${new Date(laterThisWeek.local_date! + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}.` : 'Recover well. Your next session will show here.', href: null, cta: null, icon: 'moon' }
    : next ? { kind: 'next', eyebrow: 'Next session', title: next.name, sub: `${exCount(next)} exercises. Open it when you're ready.`, href: `/c/${ws}/train?session=${next.id}`, cta: 'Start workout', icon: 'dumbbell' }
    : { kind: 'none', eyebrow: 'Today', title: 'Log how your day went', sub: 'Fill in what you measured. Skip anything you didn’t.', href: '#daily', cta: 'Log today', icon: 'activity' }
  // Food: a tile only when the client logs meals or the coach set targets. Unlogged meals never count as zero.
  const [{ data: foodRows }, { data: foodTarget }] = await Promise.all([
    supabase.from('meals').select('kcal').eq('client_id', client.id).eq('local_date', date),
    supabase.from('nutrition_targets').select('kcal').eq('client_id', client.id).lte('starts_on', date).or(`ends_on.is.null,ends_on.gte.${date}`).limit(1).maybeSingle(),
  ])
  const foodK = (foodRows ?? []).map((r) => r.kcal).filter((v): v is number => v !== null)
  const food = (foodRows ?? []).length || foodTarget ? {
    sum: foodK.length ? foodK.reduce((x, y) => x + Number(y), 0) : null, meals: (foodRows ?? []).length, target: foodTarget?.kcal ?? null,
  } : null
  const sessionNames = Object.fromEntries(planSessions.map((x) => [x.id, x.name]))
  const tile = (r: (typeof rows)[number]) => {
    const d = detailForDaily(r.key)
    const v = r.value
    const show = v === null ? null : r.key === 'sleep_hours' ? hm(v) : r.key === 'steps' ? Math.round(v).toLocaleString('en-GB') : `${v.toLocaleString('en-GB')}${r.unit ? ` ${r.unit}` : ''}`
    return { key: r.key, label: r.key === 'sleep_hours' ? 'Sleep' : r.label, show, href: d ? `/c/${ws}/progress/${d}?p=7&d=${date}` : null,
      pct: v !== null && r.target ? Math.min(100, Math.round((v / r.target) * 100)) : null, target: r.target, source: r.source }
  }

  return (
    <div className="ctoday">
      <header className="hdate">
        <div className="hdate-row">
          <div>
            <p className="cdate">{fmt(date)}</p>
            <h1>{isToday ? 'Today' : dayName}</h1>
          </div>
          <nav className="hdate-step" aria-label="Change day">
            {date > earliest ? <Link className="iconbtn" href={`/c/${ws}?date=${addDays(date, -1)}`} aria-label="Previous day"><Icon name="arrowLeft" size={18} /></Link> : <span />}
            {date < today ? <Link className="iconbtn" href={date === addDays(today, -1) ? `/c/${ws}` : `/c/${ws}?date=${addDays(date, 1)}`} aria-label="Next day"><Icon name="arrowRight" size={18} /></Link> : null}
          </nav>
        </div>
        <DayPicker base={`/c/${ws}`} days={daily.strip} selected={date} today={today} />
      </header>
      {isToday ? <HeroAction ws={ws} hero={hero} sessions={sessionNames} /> : null}
      {rows.length || food ? (
        <section aria-labelledby="sum-h" className="dsum">
          <h2 id="sum-h" className="sr">{isToday ? 'Today so far' : `${dayName} summary`}</h2>
          <ul className="dsum-grid" role="list">
            {rows.map(tile).map((t) => (
              <li key={t.key}>
                {t.href ? (
                  <Link href={t.href} className="dtile" aria-label={`${t.label}: ${t.show ?? 'not logged'}. Open history`}>
                    <span className="dtile-l">{t.label}</span>
                    <strong className={t.show ? '' : 'none'}>{t.show ?? '–'}</strong>
                    {t.pct !== null ? <span className="dtile-bar" aria-hidden="true"><i style={{ width: `${t.pct}%` }} /></span> : null}
                    <span className="dtile-s">{t.target && t.pct !== null ? `${t.pct}% of ${t.target.toLocaleString('en-GB')}` : t.show ? (t.source ? 'From your device' : 'Logged') : 'Not logged'}</span>
                  </Link>
                ) : null}
              </li>
            ))}
            {food ? (
              <li>
                <Link href={isToday ? `/c/${ws}/nutrition` : `/c/${ws}/nutrition?date=${date}`} className="dtile" aria-label={`Food: ${food.sum !== null ? `${food.sum.toLocaleString('en-GB')} kcal` : food.meals ? `${food.meals} meals, no calories logged` : 'nothing logged'}. Open nutrition`}>
                  <span className="dtile-l">Food</span>
                  <strong className={food.sum !== null ? '' : 'none'}>{food.sum !== null ? food.sum.toLocaleString('en-GB') : '–'}</strong>
                  {food.sum !== null && food.target ? <span className="dtile-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round((food.sum / food.target) * 100))}%` }} /></span> : null}
                  <span className="dtile-s">{food.sum !== null ? (food.target ? `of ${food.target.toLocaleString('en-GB')} kcal` : 'kcal') : food.meals ? `${food.meals} meal${food.meals === 1 ? '' : 's'}, no calories` : 'Not logged'}</span>
                </Link>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}
      {archived ? <p className="card notice">Your coach has paused your account. You can still see your history.</p> : null}

      {/* Desktop: the daily check-in on the left, to-dos and the rest beside it. Phones: one column, to-dos first. */}
      <div className="cgrid">
        <div className="cmain">
          <section className="card dailycard" id="daily" aria-labelledby="daily-h">
            <div className="dailytop">
              <div>
                <h2 id="daily-h">{isToday ? "Log today" : `Log ${dayName}`}</h2>
                <p className="small muted">{isToday ? 'Fill in what you have. Leave anything you didn\'t measure empty.' : `${dayName}. You can fill in or fix the last 30 days.`}</p>
              </div>
            </div>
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
              {unread.data?.length && hero.kind !== 'feedback' ? <TaskRow href={`/c/${ws}/checkin`} icon={hasVideo ? 'video' : 'mail'} tone="em" title={hasVideo ? 'Your coach sent you a video.' : 'Your coach sent feedback.'} sub={hasVideo ? 'Tap to watch it.' : 'Tap to read it.'} /> : null}
              {!lastCheckin.data && !archived && hero.kind !== 'checkin' ? <TaskRow href={`/c/${ws}/checkin`} icon="clipboard" title="Last week's check-in is ready." sub="It takes about a minute." /> : null}
            </div>
          ) : null}

          {next && !archived && hero.kind !== 'next' && hero.kind !== 'start' ? (
            <Link href={`/c/${ws}/train?session=${next.id}`} className="card nextsession">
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
