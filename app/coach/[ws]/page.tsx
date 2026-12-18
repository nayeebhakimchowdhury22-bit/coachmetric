import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { addDays, localDate, weekStart } from '@/lib/domain/dates'
import { change, greeting, pct, weekStarts, weeklySeries, type ClientRow } from '@/lib/app/dashboard'
import { EmailReminders } from '@/components/EmailReminders'
import { Icon, type IconName } from '@/components/Icon'
import { Sparkline } from '@/components/Sparkline'
import { AdherenceChart } from '@/components/AdherenceChart'

export const dynamic = 'force-dynamic'

const WEEKS = 8
const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const longDate = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

// Reads every row of a query in pages of 1,000 (the API's page size), up to a safe cap.
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, cap = 20000): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw new Error('load_failed')
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

type Delta = { value: number | null; unit: 'pts' | 'count'; vs: string }

function Kpi({ icon, tone, title, value, sub, trend, delta, href }: {
  icon: IconName; tone: string; title: string; value: string; sub: string; trend: (number | null)[]; delta: Delta; href?: string
}) {
  const d = delta.value
  const shown = d === null ? null : delta.unit === 'pts' ? Math.round(d * 100) : d
  const body = (
    <>
      <div className="kpitop">
        <span className="chip" style={{ color: tone }}><Icon name={icon} /></span>
        <span className="kpititle">{title}</span>
      </div>
      <div className="kpimid">
        <span className="kpival">{value}</span>
        <Sparkline values={trend} color={tone} />
      </div>
      <div className="kpifoot">
        {shown === null ? <span className="delta flat">No earlier data</span> : (
          <span className={`delta ${shown > 0 ? 'up' : shown < 0 ? 'down' : 'flat'}`}>
            {shown !== 0 ? <Icon name={shown > 0 ? 'arrowUp' : 'arrowDown'} size={14} /> : null}
            {shown > 0 ? '+' : ''}{shown}{delta.unit === 'pts' ? ' pts' : ''} <span className="muted">{delta.vs}</span>
          </span>
        )}
        <span className="muted small">{sub}</span>
      </div>
    </>
  )
  return href ? <Link className="kpi card" href={href}>{body}</Link> : <div className="kpi card">{body}</div>
}

export default async function CoachToday({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace, today } = await loadCoach(ws)
  const uid = await currentUserId()
  const last = addDays(weekStart(today), -7) // the most recent full week
  const starts = weekStarts(last, WEEKS)
  const from = starts[0]!
  const tz = workspace.time_zone

  const [me, queue, clients, reminders, requests, profiles, checkins, invites, planned, sub, entries, workouts, drafts, skips, intakes, overdue] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle(),
    supabase.rpc('review_queue', { ws, max_rows: 50 }),
    supabase.rpc('coach_client_list', { ws, include_archived: false, after_name: null, after_id: null, page_size: 50 }),
    supabase.rpc('my_email_reminders'),
    supabase.from('rights_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).in('status', ['open', 'in_progress']),
    all<{ id: string; created_at: string; archived_at: string | null }>((a, b) =>
      supabase.from('client_profiles').select('id, created_at, archived_at').eq('workspace_id', ws).order('id').range(a, b)),
    all<{ client_id: string; week_start: string }>((a, b) =>
      supabase.from('weekly_checkins').select('client_id, week_start').eq('workspace_id', ws).gte('week_start', from).order('id').range(a, b)),
    supabase.from('invitations').select('id', { count: 'exact', head: true }).eq('workspace_id', ws)
      .is('consumed_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()),
    supabase.from('planned_clients').select('id', { count: 'exact', head: true }).eq('workspace_id', ws),
    supabase.from('workspace_subscriptions').select('status, plans(client_places)').in('status', ['trialing', 'active']).eq('workspace_id', ws).maybeSingle(),
    all<{ client_id: string; local_date: string }>((a, b) =>
      supabase.from('metric_observations').select('client_id, local_date').eq('workspace_id', ws).gte('local_date', from).order('id').range(a, b)),
    all<{ local_date: string }>((a, b) =>
      supabase.from('workout_logs').select('local_date').eq('workspace_id', ws).gte('local_date', from).order('id').range(a, b)),
    supabase.from('review_drafts').select('checkin_id', { count: 'exact', head: true }).eq('workspace_id', ws),
    supabase.from('checkin_skip_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('status', 'pending'),
    supabase.from('intake_submissions').select('client_id').eq('workspace_id', ws).limit(1000),
    supabase.from('client_actions').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('completed_at', null).lt('due_on', today),
  ])
  if (queue.error || clients.error) throw new Error('load_failed')

  type C = { client_id: string; display_name: string; days_logged_7: number; last_entry: string | null }
  const list = (clients.data ?? []) as C[]
  const quiet = list.filter((c) => c.days_logged_7 === 0)
  const reviews = (queue.data ?? []) as { checkin_id: string; display_name: string; week_start: string }[]

  const rows: ClientRow[] = profiles.map((p) => ({
    id: p.id,
    created_on: localDate(new Date(p.created_at), tz),
    archived_on: p.archived_at ? localDate(new Date(p.archived_at), tz) : null,
  }))
  const weeks = weeklySeries(starts, rows, checkins, entries, workouts)
  const now = weeks[weeks.length - 1]!, prev = weeks[weeks.length - 2]!
  const active = list.length
  const places = (sub.data?.plans as unknown as { client_places: number } | null)?.client_places ?? null
  // Last 7 days, for the "right now" numbers.
  const logged7 = list.reduce((s, c) => s + c.days_logged_7, 0)
  const loggingNow = active ? logged7 / (active * 7) : null
  const workouts7 = workouts.filter((w) => w.local_date > addDays(today, -7)).length
  const workoutsPrev7 = workouts.filter((w) => w.local_date > addDays(today, -14) && w.local_date <= addDays(today, -7)).length
  const activeAgo = weeks[weeks.length - 5]?.active ?? null

  const answeredIntake = new Set((intakes.data ?? []).map((r) => r.client_id))
  const noIntake = list.filter((c) => !answeredIntake.has(c.client_id)).length
  const firstName = (me.data?.display_name ?? '').split(/\s+/)[0]
  const actions: { icon: IconName; title: string; hint: string; count: number; href: string; tone: string }[] = [
    { icon: 'check', title: 'Check-ins to review', hint: 'Weekly check-ins waiting for your feedback', count: reviews.length,
      href: `/coach/${ws}/checkins`, tone: 'var(--t-blue)' },
    ...((drafts.count ?? 0) > 0 ? [{ icon: 'clipboard' as const, title: 'Replies in progress', hint: 'Drafts you started and saved', count: drafts.count ?? 0, href: `/coach/${ws}/checkins?view=drafts`, tone: 'var(--t-blue)' }] : []),
    ...((skips.count ?? 0) > 0 ? [{ icon: 'calendar' as const, title: 'Skip requests', hint: 'Clients asking to skip a week', count: skips.count ?? 0, href: `/coach/${ws}/checkins?view=skips`, tone: 'var(--t-amber)' }] : []),
    { icon: 'alert', title: 'Not logged this week', hint: 'Clients with no entries in 7 days', count: quiet.length, href: `/coach/${ws}#quiet`, tone: 'var(--t-amber)' },
    { icon: 'shield', title: 'Data requests', hint: 'Reply within one month', count: requests.count ?? 0, href: `/coach/${ws}/requests`, tone: 'var(--t-rose)' },
    ...((overdue.count ?? 0) > 0 ? [{ icon: 'flame' as const, title: 'Overdue actions', hint: 'Actions past their due date, not ticked off', count: overdue.count ?? 0, href: `/coach/${ws}/clients`, tone: 'var(--t-rose)' }] : []),
    ...(noIntake > 0 ? [{ icon: 'users' as const, title: 'Starting answers missing', hint: 'Clients who haven\'t answered intake yet', count: noIntake, href: `/coach/${ws}/clients`, tone: 'var(--t-teal)' }] : []),
    { icon: 'mail', title: 'Open invitations', hint: 'Sent and not yet accepted', count: invites.count ?? 0, href: `/coach/${ws}/invite`, tone: 'var(--t-violet)' },
    ...((planned.count ?? 0) > 0 ? [{ icon: 'clipboard' as const, title: 'Planned clients', hint: 'Imported, not yet invited', count: planned.count ?? 0, href: `/coach/${ws}/invite`, tone: 'var(--t-teal)' }] : []),
  ]

  return (
    <div className="dash">
      <section className="hero rise">
        <div>
          <p className="eyebrow">{longDate(today)}</p>
          <h1>{greeting(new Date(), tz)}{firstName ? `, ${firstName}` : ''}</h1>
          <p className="herosub">
            {reviews.length ? `${reviews.length} check-in${reviews.length === 1 ? '' : 's'} waiting for you. ` : "You're up to date on check-ins. "}
            {active} active client{active === 1 ? '' : 's'}{places ? ` of ${places} places` : ''}.
          </p>
        </div>
        <div className="heroacts">
          {reviews.length ? <Link className="btn light" href={`/coach/${ws}/review/${reviews[0]!.checkin_id}`}><Icon name="check" size={18} /> Start reviewing</Link> : null}
          <Link className="btn ghost" href={`/coach/${ws}/invite`}><Icon name="plus" size={18} /> Invite a client</Link>
        </div>
        <svg className="herodeco" viewBox="0 0 400 160" aria-hidden="true" focusable="false" preserveAspectRatio="none">
          <path d="M0 130 C60 110 90 140 150 100 S260 60 300 70 S370 30 400 20" fill="none" stroke="currentColor" strokeWidth="2" opacity=".35" />
          <path d="M0 150 C70 140 110 150 170 125 S270 100 320 105 S380 80 400 70" fill="none" stroke="currentColor" strokeWidth="2" opacity=".2" />
        </svg>
      </section>

      {requests.count ? (
        <p className="card notice"><strong>{requests.count === 1 ? '1 data request' : `${requests.count} data requests`}</strong> from clients need a reply within one month. <Link href={`/coach/${ws}/requests`}>See requests</Link></p>
      ) : null}

      <section className="kpis" aria-label="Key numbers">
        <Kpi icon="users" tone="var(--t-teal)" title="Active clients" value={String(active)}
          sub={places ? `${places - active} places left` : 'No plan yet'} trend={weeks.map((w) => w.active)}
          delta={{ value: change(active, activeAgo), unit: 'count', vs: 'vs 4 weeks ago' }} href={`/coach/${ws}/clients`} />
        <Kpi icon="check" tone="var(--t-blue)" title="Check-in rate" value={pct(now.checkinRate)}
          sub={`Week of ${label(now.start)}`} trend={weeks.map((w) => w.checkinRate)}
          delta={{ value: change(now.checkinRate, prev.checkinRate), unit: 'pts', vs: 'vs week before' }} />
        <Kpi icon="activity" tone="var(--t-violet)" title="Days logged" value={pct(loggingNow)}
          sub="Last 7 days, all clients" trend={weeks.map((w) => w.loggingRate)}
          delta={{ value: change(loggingNow, now.loggingRate), unit: 'pts', vs: 'vs last full week' }} />
        <Kpi icon="dumbbell" tone="var(--t-amber)" title="Workouts logged" value={String(workouts7)}
          sub="Last 7 days" trend={weeks.map((w) => w.workouts)}
          delta={{ value: workouts7 - workoutsPrev7, unit: 'count', vs: 'vs 7 days before' }} />
      </section>

      <div className="split">
        <section className="card panel rise" aria-labelledby="adh">
          <div className="panelhead">
            <div>
              <h2 id="adh">Client adherence</h2>
              <p className="small">Last {WEEKS} full weeks. Share of active clients who sent their check-in, and share of days with any entry.</p>
            </div>
          </div>
          {active || profiles.length ? (
            <AdherenceChart names={['Check-ins sent', 'Days logged']}
              points={weeks.map((w) => ({ label: label(w.start), a: w.checkinRate, b: w.loggingRate }))} />
          ) : <p className="empty">The chart fills in once your first client starts logging.</p>}
        </section>

        <section className="card panel rise" aria-labelledby="act">
          <div className="panelhead"><h2 id="act">Action centre</h2></div>
          <ul className="actions">
            {actions.map((a) => (
              <li key={a.title}>
                <Link href={a.href} className={a.count ? '' : 'done'}>
                  <span className="chip" style={{ color: a.tone }}><Icon name={a.icon} /></span>
                  <span className="acttext"><strong>{a.title}</strong><span>{a.hint}</span></span>
                  <span className={`count${a.count ? '' : ' zero'}`}>{a.count}</span>
                  <Icon name="chevron" size={16} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="split even">
        <section className="card panel" id="review" aria-labelledby="rv">
          <div className="panelhead"><h2 id="rv">Check-ins to review</h2>{reviews.length ? <span className="pill">{reviews.length}</span> : null}<Link className="small" href={`/coach/${ws}/checkins`} style={{ marginLeft: 'auto' }}>See all</Link></div>
          {!reviews.length ? <p className="empty">You're all caught up.</p> : (
            <ul className="people">
              {reviews.map((q) => (
                <li key={q.checkin_id}>
                  <span className="avatar">{q.display_name.slice(0, 1).toUpperCase()}</span>
                  <span className="grow"><strong>{q.display_name}</strong><span className="small muted">Week of {label(q.week_start)}</span></span>
                  <Link className="btn small" href={`/coach/${ws}/review/${q.checkin_id}`}>Review</Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card panel" id="quiet" aria-labelledby="nl">
          <div className="panelhead"><h2 id="nl">Not logged this week</h2>{quiet.length ? <span className="pill warn">{quiet.length}</span> : null}</div>
          {!list.length ? (
            <p className="empty">No clients yet. <Link href={`/coach/${ws}/invite`}>Invite your first client</Link>.</p>
          ) : !quiet.length ? <p className="empty">Everyone has logged something in the last 7 days.</p> : (
            <ul className="people">
              {quiet.map((c) => (
                <li key={c.client_id}>
                  <span className="avatar">{c.display_name.slice(0, 1).toUpperCase()}</span>
                  <span className="grow"><Link href={`/coach/${ws}/clients/${c.client_id}`}><strong>{c.display_name}</strong></Link>
                    <span className="small muted">{c.last_entry ? `Last entry ${label(c.last_entry)}` : 'No entries yet'}</span></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card panel" aria-labelledby="em">
        <div className="panelhead"><h2 id="em">Emails</h2></div>
        <EmailReminders initial={reminders.data !== false} label="Missed check-in alerts"
          hint="One email on Wednesday if any client hasn't sent last week's check-in. It never names the client." />
      </section>
    </div>
  )
}
