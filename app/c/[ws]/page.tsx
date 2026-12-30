import { loadHabits, lockedText } from '@/lib/app/habit-data'
import { HabitWeek } from '@/components/HabitWeek'
import { HabitControl } from '@/components/HabitControl'
import { TIERS, ruleText } from '@/lib/app/habits'
import Link from 'next/link'
import { loadMyClient, isoDate } from '@/lib/app/context'
import { addDays, localDate, weekStart } from '@/lib/domain/dates'
import { dayName as weekdayName, dueDate, joinedBy, openWeek } from '@/lib/app/checkin-day'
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
import { DayCounts } from '@/components/client/DayCounts'
import { DateSheet } from '@/components/client/DateSheet'
import { WorkoutCard, type SessionInfo, type WorkoutState } from '@/components/client/WorkoutCard'
import { RX_COLS, toEditorExercise, type ExerciseRow } from '@/lib/app/plan-rows'
import { loadDays } from '@/lib/app/plan-data'
import { applyRx, rxNumberOn } from '@/lib/app/weekly'
import { splitSessionName } from '@/lib/app/session-name'
import { HeroAction, type Hero } from '@/components/client/HeroAction'
import { detailForDaily, hm } from '@/lib/app/metric-detail'
import { CoachNote, type Note } from '@/components/client/CoachNote'
import { sessionLine } from '@/lib/app/outcome'
import { clock } from '@/lib/app/video'
import type { Workout } from '@/lib/app/training'

export const dynamic = 'force-dynamic'

const fmt = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

export default async function ClientToday({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ date?: string; log?: string }> }) {
  const { ws } = await params
  const { date: asked, log: openLog } = await searchParams
  const { supabase, workspace, today, client } = await loadMyClient(ws)
  const earliest = addDays(today, -30)
  const date = asked && isoDate.safeParse(asked).success && asked <= today && asked >= earliest ? asked : today
  const ckDay = client.checkin_day as number
  const ckWeek = openWeek(today, ckDay), ckDue = dueDate(ckWeek, ckDay)

  const thisWeek = weekStart(today)
  const [daily, dayPhotos, lastCheckin, unread, recent, trained, actions, intake, habits, plan, lastWorkout, todayPlan, thread, openForms, replies] = await Promise.all([
    loadDailyCheckin(supabase, ws, client.id, workspace.units, today, date, workspace.nutrition_on),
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
    supabase.from('programme_assignments').select(`version_id, starts_on, programme_versions(weeks, programme_sessions(id, name, position, session_exercises(${RX_COLS})))`)
      .eq('client_id', client.id).lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`).order('starts_on', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('workout_logs').select('id, session_id, version_id, local_date').eq('client_id', client.id)
      .order('local_date', { ascending: false }).order('completed_at', { ascending: false }).limit(1).maybeSingle(),
    // A session the coach planned for today on the calendar comes first.
    supabase.rpc('calendar_sessions', { ws, client: client.id, from_d: thisWeek, to_d: addDays(thisWeek, 6) }),
    myThread(supabase, ws),
    supabase.from('form_requests').select('id, questionnaires(name)').eq('client_id', client.id).is('answered_at', null).order('sent_at').limit(10),
    // The newest replies the coach has sent (the database shows a client nothing that is still a draft).
    supabase.from('checkin_reviews').select('checkin_id, reviewer_id, reviewed_at, acknowledged_at, note, checkin_review_items(position, body_snapshot), weekly_checkins!inner(client_id, week_start, client_actions(id))')
      .eq('weekly_checkins.client_id', client.id).order('reviewed_at', { ascending: false }).limit(6),
  ])
  const forms = (openForms.data ?? []) as unknown as { id: string; questionnaires: { name: string } | null }[]
  const newMsgs = thread?.unread ?? 0
  const rows = daily.rows
  // Connected devices: what they recorded for this day, offered for the client to confirm.
  const autofill = await loadAutofill(supabase, ws, client.id, date, workspace.units, rows).catch(() => null)

  type PlanSessions = { weeks: number | null; programme_sessions: { id: string; name: string; position: number; session_exercises: (ExerciseRow & { position: number })[] }[] } | null
  const version = (plan.data?.programme_versions ?? null) as unknown as PlanSessions
  const planSessions = [...(version?.programme_sessions ?? [])].sort((a, b) => a.position - b.position)
  const last = lastWorkout.data
  const doneToday = last && last.local_date === today ? planSessions.find((x) => x.id === last.session_id) ?? null : null
  const weekPlan = (todayPlan.data ?? []) as { session_id: string; local_time: string; local_date?: string; original_date?: string }[]
  const plannedToday = weekPlan.filter((p) => !p.local_date || p.local_date === today)
    .map((p) => ({ s: planSessions.find((x) => x.id === p.session_id), time: p.local_time.slice(0, 5) }))
    .find((p) => p.s && p.s.id !== doneToday?.id) ?? null
  const next = plannedToday?.s ?? nextSession(planSessions, last && last.version_id === plan.data?.version_id ? last.session_id : null)
  const archived = !!client.archived_at
  const checkinOpen = !lastCheckin.data && joinedBy(client.joined, ckWeek)
  const days7 = new Set((recent.data ?? []).map((r) => r.local_date)).size
  const first = client.display_name.split(/\s+/)[0]
  const isToday = date === today
  const dayName = isToday ? 'Today' : new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
  // Unread feedback that carries a video from the coach says so.
  const unreadIds = (unread.data ?? []).map((r) => r.checkin_id)
  const hasVideo = unreadIds.length ? !!(await supabase.from('checkin_videos').select('id').in('checkin_id', unreadIds).limit(1)).data?.length : false
  // The one thing to do now. Order: today's planned session, unread feedback, the weekly check-in, then the plan.
  const exCount = (x: { session_exercises: unknown[] }) => x.session_exercises.length
  const laterThisWeek = weekPlan.filter((p) => p.local_date && p.local_date > today).sort((a, b) => a.local_date!.localeCompare(b.local_date!))[0]
  const laterName = laterThisWeek ? planSessions.find((x) => x.id === laterThisWeek.session_id)?.name : null
  const usesCalendar = weekPlan.length > 0
  const hero: Hero = archived ? { kind: 'none', eyebrow: 'Account paused', title: 'Your coach has paused your account', sub: 'You can still look back at everything you logged.', href: null, cta: null, icon: 'pause' }
    : plannedToday?.s ? { kind: 'start', eyebrow: `Planned for today · ${plannedToday.time}`, title: plannedToday.s.name, sub: `${exCount(plannedToday.s)} exercises. Log each set as you go.`, href: `/c/${ws}/train?session=${plannedToday.s.id}`, cta: 'Start workout', icon: 'dumbbell' }
    : unread.data?.length ? (hasVideo
      ? { kind: 'feedback', eyebrow: 'From your coach', title: 'Your coach sent you a video', sub: 'A video reply to your check-in, with what to focus on next.', href: `/c/${ws}/checkin`, cta: 'Watch video', icon: 'video' }
      : { kind: 'feedback', eyebrow: 'From your coach', title: 'Your feedback is ready', sub: 'Your coach replied to your check-in.', href: `/c/${ws}/checkin`, cta: 'Read feedback', icon: 'mail' })
    : checkinOpen ? { kind: 'checkin', eyebrow: 'Weekly check-in', title: 'Your weekly check-in is ready', sub: `${ckDue === today ? 'Due today' : ckDue > today ? `Due on ${weekdayName(ckDay)}` : `Was due on ${weekdayName(ckDay)}`}. It takes about a minute.`, href: `/c/${ws}/checkin`, cta: 'Complete check-in', icon: 'clipboard' }
    : doneToday ? { kind: 'done', eyebrow: 'Done today', title: doneToday.name, sub: next ? `Next up: ${next.name}.` : 'Nice work.', href: `/c/${ws}/train`, cta: 'See your workout', icon: 'checkCircle' }
    : usesCalendar && !plannedToday ? { kind: 'rest', eyebrow: 'Rest day', title: 'Nothing planned today', sub: laterThisWeek && laterName ? `Next: ${laterName} on ${new Date(laterThisWeek.local_date! + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}.` : 'Recover well. Your next session will show here.', href: null, cta: null, icon: 'moon' }
    : next ? { kind: 'next', eyebrow: 'Next session', title: next.name, sub: `${exCount(next)} exercises. Open it when you're ready.`, href: `/c/${ws}/train?session=${next.id}`, cta: 'Start workout', icon: 'dumbbell' }
    : { kind: 'none', eyebrow: 'Today', title: 'Log how your day went', sub: 'Fill in what you measured. Skip anything you didn’t.', href: '#daily', cta: 'Log today', icon: 'activity' }
  // Phones: the workout surface answers only "what am I training today". Feedback and the weekly check-in keep their
  // own rows below the Daily log. Nothing planned today, or no programme, leaves the Daily log first. A plan that
  // failed to load says so; it is never read as a rest day.
  const days = version?.weeks && plan.data ? await loadDays(supabase, plan.data.version_id) : []
  const sessionInfo: SessionInfo = Object.fromEntries(planSessions.map((x) => {
    const planned = weekPlan.find((p) => p.session_id === x.id && (!p.local_date || p.local_date === today))
    const n = plan.data ? rxNumberOn(days, x.id, plan.data.starts_on, version?.weeks, today, planned?.original_date) : 0
    const per = [...x.session_exercises].sort((a, b) => a.position - b.position).map((e) => applyRx(toEditorExercise(e), n).sets)
    return [x.id, { name: x.name, exercises: per.length, sets: per.reduce((a, b) => a + b, 0), per }]
  }))
  // A finished session shows what was really logged, and a comparison only where an earlier result supports one.
  let doneDetail = { sets: 0, of: 0, logged: [] as number[], line: null as string | null }
  if (doneToday && last) {
    const { data: hist } = await supabase.from('workout_logs').select('id, session_id, local_date, started_at, completed_at, set_logs(exercise_id, set_number, kg, reps, seconds, warmup, substitute_for, exercises!set_logs_exercise_id_fkey(name))')
      .eq('client_id', client.id).order('local_date', { ascending: false }).order('completed_at', { ascending: false }).limit(120)
    const rowsOf = (hist ?? []) as unknown as (Omit<Workout, 'sets'> & { set_logs: (Workout['sets'][number] & { exercises: { name: string } | null })[] })[]
    const names = new Map(rowsOf.flatMap((w) => w.set_logs.map((x) => [x.exercise_id, x.exercises?.name ?? 'Exercise'] as [string, string])))
    const units = new Map(doneToday.session_exercises.map((e) => { const x = toEditorExercise(e); return [x.exercise_id, x.load_unit] as const }))
    const mine = rowsOf.find((w) => w.id === last.id)
    // Which set of the plan each logged set answers, so the line fills exactly those.
    const start = new Map<string, number>()
    let n = 0
    const order = [...doneToday.session_exercises].sort((a, b) => a.position - b.position)
    order.forEach((e, i) => { start.set(e.exercise_id as string, n); n += sessionInfo[doneToday.id]?.per?.[i] ?? 0 })
    doneDetail = {
      logged: (mine?.set_logs ?? []).filter((x) => (x.reps > 0 || x.seconds) && start.has(x.substitute_for ?? x.exercise_id)).map((x) => start.get(x.substitute_for ?? x.exercise_id)! + x.set_number - 1),
      sets: mine?.set_logs.filter((x) => x.reps > 0 || x.seconds).length ?? 0, of: sessionInfo[doneToday.id]?.sets ?? 0,
      line: sessionLine(rowsOf.map((w) => ({ ...w, sets: w.set_logs.map((x) => ({ ...x, kg: Number(x.kg) })) })), last.id, names, (x) => units.get(x) ?? 'kg'),
    }
  }
  const workout: WorkoutState = archived ? { kind: 'quiet' }
    : plan.error || todayPlan.error || lastWorkout.error ? { kind: 'error' }
    : plannedToday?.s ? { kind: 'planned', session: plannedToday.s.id, when: `Today at ${plannedToday.time}`, href: `/c/${ws}/train?session=${plannedToday.s.id}` }
    : doneToday ? { kind: 'done', session: doneToday.id, when: 'Done today', ...doneDetail, href: `/c/${ws}/train?summary=${last!.id}#w-${last!.id}`, after: next && next.id !== doneToday.id ? `Next: ${splitSessionName(next.name).title}` : null }
    : !next ? (isToday ? { kind: 'empty', text: 'No programme yet. Your coach will add one here. Until then, log your day below.' } : { kind: 'quiet' })
    : usesCalendar ? { kind: 'rest', next: laterName ? splitSessionName(laterName).title : null, href: `/c/${ws}/train`,
        when: laterThisWeek ? `${new Date(laterThisWeek.local_date! + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} at ${laterThisWeek.local_time.slice(0, 5)}` : null,
        cta: checkinOpen ? { href: `/c/${ws}/checkin`, text: 'Complete check-in', sub: `${ckDue === today ? 'Due today.' : ckDue > today ? `Due on ${weekdayName(ckDay)}.` : `Was due on ${weekdayName(ckDay)}.`} It takes about a minute.` } : null }
    : { kind: 'next', session: next.id, when: 'Next session', href: `/c/${ws}/train?session=${next.id}` }
  const short = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' }).replace(',', '')
  // The latest reply, in the coach's words: one not read yet, or one from the last seven days.
  type Reply = { checkin_id: string; reviewer_id: string; reviewed_at: string; acknowledged_at: string | null; note: string | null; checkin_review_items: { position: number; body_snapshot: string }[] | null; weekly_checkins: { week_start: string; client_actions: { id: string }[] | null } }
  const sent = (replies.data ?? []) as unknown as Reply[]
  const reply = isToday && !archived ? sent.find((r) => !r.acknowledged_at) ?? sent.find((r) => Date.parse(r.reviewed_at) > Date.parse(today) - 7 * 86400000) ?? null : null
  let note: Note | null = null
  if (reply) {
    const [{ data: coaches }, { data: vid }] = await Promise.all([
      supabase.rpc('coach_names', { ws }),
      supabase.from('checkin_videos').select('duration_s').eq('checkin_id', reply.checkin_id).maybeSingle(),
    ])
    const items = [...(reply.checkin_review_items ?? [])].sort((a, b) => a.position - b.position).map((i) => i.body_snapshot)
    const lead = reply.note?.trim() || items[0] || null
    const on = localDate(new Date(reply.reviewed_at), workspace.time_zone)
    note = { id: reply.checkin_id, coach: (coaches as { membership_id: string; display_name: string }[] | null)?.find((c) => c.membership_id === reply.reviewer_id)?.display_name ?? 'your coach',
      when: on === today ? 'today' : on === addDays(today, -1) ? 'yesterday' : short(on, { weekday: 'short', day: 'numeric', month: 'short' }), week: short(reply.weekly_checkins.week_start, { day: 'numeric', month: 'short' }),
      text: lead, more: items.length, unread: !reply.acknowledged_at, video: vid ? clock(vid.duration_s) : null, actions: reply.weekly_checkins.client_actions?.length ?? 0 }
  }
  // The rows below never repeat what the header or the coach's note already says.
  const noteCovers = !!note?.unread && (unread.data?.length ?? 0) === 1
  const headerHasCheckin = workout.kind === 'rest' && !!workout.cta
  const habitsLeft = habits.filter((h) => h.starts_on <= today && !h.paused && !h.locked && !h.linked && h.todayValue === null).length
  // Food: a tile only when the client logs meals or the coach set targets. Unlogged meals never count as zero.
  // A day brought in from MyFitnessPal uses that alone.
  const [{ data: ownRows }, { data: mfpRows }, { data: foodTarget }] = !workspace.nutrition_on ? [{ data: null }, { data: null }, { data: null }] : await Promise.all([
    supabase.from('meals').select('kcal').eq('client_id', client.id).eq('local_date', date),
    supabase.from('nutrition_imports').select('kcal').eq('client_id', client.id).eq('local_date', date),
    supabase.from('nutrition_targets').select('id').eq('client_id', client.id).lte('starts_on', date).or(`ends_on.is.null,ends_on.gte.${date}`).limit(1).maybeSingle(),
  ])
  const foodRows = mfpRows?.length ? mfpRows : ownRows
  const foodK = (foodRows ?? []).map((r) => r.kcal).filter((v): v is number => v !== null)
  const food = (foodRows ?? []).length || foodTarget ? {
    sum: foodK.length ? Math.round(foodK.reduce((x, y) => x + Number(y), 0)) : null, meals: (foodRows ?? []).length,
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
    <DayCounts><div className="ctoday">
      <div className="tdeck">
      <header className="hdate">
        <div className="hdate-row">
          <div className="hdate-t">
            <p className="cdate dk-only">{fmt(date)}</p>
            <h1>{isToday ? 'Today' : <><span className="dk-only">{dayName}</span><span className="ph-only">{short(date, { weekday: 'long' })}</span></>}</h1>
            <div className="ph-only"><DateSheet base={`/c/${ws}`} selected={date} today={today} earliest={earliest} label={short(date, isToday ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' })} /></div>
          </div>
          <nav className="hdate-step dk-only" aria-label="Change day">
            {date > earliest ? <Link className="iconbtn" href={`/c/${ws}?date=${addDays(date, -1)}`} aria-label="Previous day"><Icon name="arrowLeft" size={18} /></Link> : <span />}
            {date < today ? <Link className="iconbtn" href={date === addDays(today, -1) ? `/c/${ws}` : `/c/${ws}?date=${addDays(date, 1)}`} aria-label="Next day"><Icon name="arrowRight" size={18} /></Link> : null}
          </nav>
        </div>
        <DayPicker base={`/c/${ws}`} days={daily.strip} selected={date} today={today} />
      </header>
      {isToday ? <HeroAction ws={ws} hero={hero} sessions={sessionNames} /> : null}
      {isToday ? <WorkoutCard ws={ws} state={workout} sessions={sessionInfo} /> : null}
      </div>
      {note ? <CoachNote ws={ws} note={note} /> : null}
      {rows.length || food ? (
        <section aria-labelledby="sum-h" className="dsum dk-only">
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
                <Link href={isToday ? `/c/${ws}/nutrition` : `/c/${ws}/nutrition?date=${date}`} className="dtile">
                  <span className="dtile-l">Food</span>
                  <strong className={food.sum !== null ? '' : 'none'}>{food.sum !== null ? food.sum.toLocaleString('en-GB') : '–'}</strong>
                  <span className="dtile-s">{food.sum !== null ? 'kcal' : food.meals ? `${food.meals} meal${food.meals === 1 ? '' : 's'}, no calories` : 'Not logged'}</span>
                  <span className="sr"> Open nutrition</span>
                </Link>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}
      {archived ? <p className="card notice">Your coach has paused your account. You can still see your history.</p> : null}

      {/* Desktop: the daily check-in on the left, to-dos and the rest beside it. Phones: one column, the Daily log first, then what is due. */}
      <div className="cgrid">
        <div className="cmain">
          <div className="card dailycard">
            <section id="daily" aria-label={isToday ? 'Daily log' : `Daily log, ${dayName}`} tabIndex={-1}>
              <div className="dailytop dk-only">
                <div>
                  <h2>{isToday ? 'Log today' : `Log ${dayName}`}</h2>
                  <p className="small muted">{isToday ? 'Fill in what you have. Leave anything you didn\'t measure empty.' : `${dayName}. You can fill in or fix the last 30 days.`}</p>
                </div>
              </div>
              <MetricDay key={date} ws={ws} date={date} rows={rows} readOnly={archived} extras={{
                dateText: short(date, { weekday: 'short', day: 'numeric', month: 'short' }), autofill, openAll: openLog === 'all', meals: daily.meals,
                food: food ? { text: food.sum !== null ? `${food.sum.toLocaleString('en-GB')} kcal` : food.meals ? `${food.meals} meal${food.meals === 1 ? '' : 's'}` : null, href: isToday ? `/c/${ws}/nutrition` : `/c/${ws}/nutrition?date=${date}` } : null,
              }} />
            </section>
            <div className="dayphotos">
              <div className="spread"><h3>Progress photos <span className="small muted">optional</span></h3><Link className="link small" href={`/c/${ws}/photos`}>All photos</Link></div>
              <p className="small muted" style={{ margin: '0 0 8px' }}>Only you and your coach can see them. Same light and spot each time makes changes easier to see.</p>
              <PhotoPicker key={date} ws={ws} date={date} photos={(dayPhotos.data ?? []) as DayPhoto[]} readOnly={archived} />
            </div>
          </div>

        </div>
        <div className="cside">
          {(!intake.data && !archived) || unread.data?.length || newMsgs || (forms.length && !archived) || (checkinOpen && !archived) ? (
            <div className="tasklist" aria-label="To do">
              {!intake.data && !archived ? <TaskRow href={`/c/${ws}/intake`} icon="edit" className="intakecta" title="Tell your coach about you." sub="A few quick starting questions, about two minutes." /> : null}
              {!archived ? forms.map((f) => <TaskRow key={f.id} href={`/c/${ws}/forms/${f.id}`} icon="clipboard" tone="em" title={`${f.questionnaires?.name ?? 'Form'}.`} sub="Your coach sent you this form to fill in." />) : null}
              {newMsgs ? <TaskRow href={`/c/${ws}/messages`} icon="message" tone="em" title={newMsgs === 1 ? 'New message from your coach.' : `${newMsgs} new messages from your coach.`} sub="Tap to read." /> : null}
              {unread.data?.length && !(noteCovers && hero.kind === 'feedback') ? <TaskRow className={hero.kind === 'feedback' ? 'ph-only' : noteCovers ? 'dk-only' : undefined} href={`/c/${ws}/checkin`} icon={hasVideo ? 'video' : 'mail'} tone="em" title={hasVideo ? 'Your coach sent you a video.' : 'Your coach sent feedback.'} sub={hasVideo ? 'Tap to watch it.' : 'Tap to read it.'} /> : null}
              {checkinOpen && !archived && !(headerHasCheckin && hero.kind === 'checkin') ? <TaskRow className={hero.kind === 'checkin' ? 'ph-only' : headerHasCheckin ? 'dk-only' : undefined} href={`/c/${ws}/checkin`} icon="clipboard" title={hero.kind === 'checkin' ? 'Your weekly check-in is ready.' : "Last week's check-in is ready."} sub={hero.kind === 'checkin' ? `${ckDue === today ? 'Due today.' : ckDue > today ? `Due on ${weekdayName(ckDay)}.` : `Was due on ${weekdayName(ckDay)}.`}` : 'It takes about a minute.'} /> : null}
            </div>
          ) : null}

          {next && !archived && hero.kind !== 'next' && hero.kind !== 'start' ? (
            <Link href={`/c/${ws}/train?session=${next.id}`} className="card nextsession dk-only">
              <span className="eyebrow">{plannedToday ? `Planned for today at ${plannedToday.time}` : doneToday ? `Done today: ${doneToday.name}` : 'Next session'}</span>
              <strong>{doneToday && !plannedToday ? `Up next: ${next.name}` : next.name}</strong>{' '}
              <span className="muted">{exCount(next)} exercises · {doneToday && !plannedToday ? 'open when you are ready' : 'tap to start'}</span>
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
              <div className="spread"><h2 style={{ marginTop: 0 }}>Your habits</h2>{habitsLeft ? <span className="small muted ph-only">{habitsLeft} to log</span> : null}</div>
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
    </div></DayCounts>
  )
}
