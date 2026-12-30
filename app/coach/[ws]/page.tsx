import Link from 'next/link'
import { loadCoach, uuid } from '@/lib/app/context'
import { loadClientRow, type ProfileClient } from '@/lib/app/client-profile'
import { ClientPreview } from '@/components/clients/ClientPreview'
import { addDays, localDate, weekStart } from '@/lib/domain/dates'
import { change, pct, weekStarts, weeklySeries, type ClientRow } from '@/lib/app/dashboard'
import { attentionQueue, type Reason } from '@/lib/app/attention'
import { allClients, inBatches, scanById } from '@/lib/app/client-data'
import { latestAlerts } from '@/lib/app/alert-data'
import { alertText, KINDS } from '@/lib/app/alerts'
import { DEFAULT_DAY, checkinState } from '@/lib/app/checkin-day'
import { OVERDUE_DAYS, hoursSince } from '@/lib/app/queue'
import { Icon, type IconName } from '@/components/Icon'
import { Kpi } from '@/components/Kpi'
import { EmptyState } from '@/components/PageHeader'
import { GetStarted } from '@/components/GetStarted'
import { reviewSignals } from '@/lib/app/review-signals'
import { startSteps } from '@/lib/app/get-started'
import { AdherenceChart } from '@/components/AdherenceChart'
import { aiOn } from '@/lib/ai/server'
import { SignalActions, CheckNow } from '@/components/ai/SignalActions'
import '@/app/ai.css'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const longDate = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const dayName = (d: string, today: string) => d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow'
  : new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')
const ago = (iso: string, now: Date) => {
  const m = Math.round((now.getTime() - Date.parse(iso)) / 60000)
  if (m < 60) return `${Math.max(1, m)} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d < 7 ? `${d} d ago` : label(iso.slice(0, 10))
}
const RANGES = ['4', '8', '12']
const TONE: Record<Reason['tone'], string> = { rose: 'overdue', blue: 'pending', violet: 'draft', amber: 'skip', mut: 'muted' }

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

// Coach command centre: what needs doing now (attention queue), the few numbers that describe the
// coaching business this week, and what is coming up. Every figure states its period.
export default async function CoachToday({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ range?: string; preview?: string; attn?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const range = RANGES.includes(sp.range ?? '') ? sp.range! : '8'
  const WEEKS = Number(range)
  const { supabase, workspace, today } = await loadCoach(ws)
  const now = new Date()
  const tz = workspace.time_zone
  const last = addDays(weekStart(today), -7) // the most recent full week
  const starts = weekStarts(last, WEEKS)
  const from = starts[0]!

  const [queue, list, requests, profiles, checkins, invites, planned, sub, entries, workouts, drafts, skips, approvedSkips, intakes, lateActions, sessions, activity, everInvited, everAssigned, everReplied] = await Promise.all([
    supabase.rpc('review_queue', { ws, max_rows: 99 }),
    allClients(supabase, ws),
    supabase.from('rights_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).in('status', ['open', 'in_progress']),
    all<{ id: string; created_at: string; archived_at: string | null; checkin_day: number }>((a, b) =>
      supabase.from('client_profiles').select('id, created_at, archived_at, checkin_day').eq('workspace_id', ws).order('id').range(a, b)),
    all<{ client_id: string; week_start: string }>((a, b) =>
      supabase.from('weekly_checkins').select('client_id, week_start').eq('workspace_id', ws).gte('week_start', from).order('id').range(a, b)),
    supabase.from('invitations').select('id', { count: 'exact', head: true }).eq('workspace_id', ws)
      .is('consumed_at', null).is('revoked_at', null).gt('expires_at', now.toISOString()),
    supabase.from('planned_clients').select('id', { count: 'exact', head: true }).eq('workspace_id', ws),
    supabase.from('workspace_subscriptions').select('status, plans(client_places)').in('status', ['trialing', 'active']).eq('workspace_id', ws).maybeSingle(),
    // The biggest read on the page: every entry in the range. One keyset scan per week, side by side.
    inBatches(starts.concat(weekStart(today)), 6, (wk) => scanById<{ id: string; client_id: string; local_date: string }>((after) => {
      let q = supabase.from('metric_observations').select('id, client_id, local_date').eq('workspace_id', ws).gte('local_date', wk).lte('local_date', addDays(wk, 6))
      if (after) q = q.gt('id', after)
      return q.order('id').limit(1000)
    })).then((x) => x.flat()),
    all<{ local_date: string }>((a, b) =>
      supabase.from('workout_logs').select('local_date').eq('workspace_id', ws).gte('local_date', from).order('id').range(a, b)),
    supabase.from('review_drafts').select('checkin_id').eq('workspace_id', ws).limit(1000),
    supabase.from('checkin_skip_requests').select('client_id').eq('workspace_id', ws).eq('status', 'pending').limit(1000),
    supabase.from('checkin_skip_requests').select('client_id, week_start').eq('workspace_id', ws).eq('status', 'approved').gte('week_start', last).limit(1000),
    supabase.from('intake_submissions').select('client_id').eq('workspace_id', ws).limit(3000),
    supabase.from('client_actions').select('client_id').eq('workspace_id', ws).is('completed_at', null).lt('due_on', today).limit(3000),
    supabase.rpc('calendar_sessions', { ws, client: null, from_d: today, to_d: addDays(today, 6) }),
    latestAlerts(supabase, ws, true, 8).catch(() => []),
    // Whether the first jobs are done, for a new coach's list.
    supabase.from('invitations').select('id').eq('workspace_id', ws).limit(1),
    supabase.from('programme_assignments').select('id').eq('workspace_id', ws).limit(1),
    supabase.from('checkin_reviews').select('checkin_id').eq('workspace_id', ws).limit(1),
  ])
  if (queue.error) throw new Error('load_failed')
  // AI assistance: the "Needs review" filter reads stored signals; nothing is computed or sent on page load.
  const ai = await aiOn(supabase, ws)
  type Sig = { id: string; client_id: string; kind: string; title: string; detail: string; owner_side: string; evidence: { label: string; href: string }[]; observed_on: string; status: string; snoozed_until: string | null; last_seen: string }
  const sigRows = ai ? ((await supabase.from('ai_signals').select('id, client_id, kind, title, detail, owner_side, evidence, observed_on, status, snoozed_until, last_seen')
    .eq('workspace_id', ws).in('status', ['open', 'snoozed']).order('observed_on', { ascending: false }).limit(500)).data ?? []) as Sig[] : []

  const reviews = (queue.data ?? []) as { checkin_id: string; client_id: string; display_name: string; week_start: string; submitted_at: string }[]
  const draftIds = new Set((drafts.data ?? []).map((d) => d.checkin_id as string))
  const overdue = reviews.filter((r) => !draftIds.has(r.checkin_id) && hoursSince(r.submitted_at, now) >= OVERDUE_DAYS * 24).length
  const rows: ClientRow[] = profiles.map((p) => ({ id: p.id, created_on: localDate(new Date(p.created_at), tz), archived_on: p.archived_at ? localDate(new Date(p.archived_at), tz) : null }))
  const joined = new Map(rows.map((r) => [r.id, r.created_on]))
  const weeks = weeklySeries(starts, rows, checkins, entries, workouts)
  const nowWk = weeks[weeks.length - 1]!, prevWk = weeks[weeks.length - 2] ?? null
  const active = list.length
  const places = (sub.data?.plans as unknown as { client_places: number } | null)?.client_places ?? null
  const logged7 = list.reduce((s, c) => s + c.days_logged_7, 0)
  const loggingNow = active ? logged7 / (active * 7) : null
  const workouts7 = workouts.filter((w) => w.local_date > addDays(today, -7)).length
  const workoutsPrev7 = workouts.filter((w) => w.local_date > addDays(today, -14) && w.local_date <= addDays(today, -7)).length
  const activeAgo = weeks[weeks.length - 5]?.active ?? null

  const intakeDone = new Set((intakes.data ?? []).map((r) => r.client_id as string))
  const lateBy = new Map<string, number>()
  for (const a of lateActions.data ?? []) lateBy.set(a.client_id as string, (lateBy.get(a.client_id as string) ?? 0) + 1)
  const covered = new Set([...checkins.filter((k) => k.week_start === last).map((k) => k.client_id), ...(approvedSkips.data ?? []).filter((s) => s.week_start === last).map((s) => s.client_id as string)])
  const days = new Map(profiles.map((p) => [p.id, p.checkin_day]))
  // Missing starting answers is counted once under "Also waiting", not repeated on every row, so the list
  // holds only clients who need the coach now and matches the Clients page's Needs review and Needs attention.
  const attention = attentionQueue({
    now, today, lastWeek: last,
    clients: list.map((c) => ({ id: c.client_id, name: c.display_name, joined: joined.get(c.client_id) ?? today, daysLogged7: c.days_logged_7, lastEntry: c.last_entry, checkinDay: days.get(c.client_id) })),
    waiting: reviews, drafts: draftIds, skips: new Set((skips.data ?? []).map((s) => s.client_id as string)), overdueActions: lateBy, coveredLastWeek: covered, intakeDone,
  }).map((r) => ({ ...r, reasons: r.reasons.filter((x) => x.kind !== 'intake') })).filter((r) => r.reasons.length)
  // What each waiting check-in is about, in one line, for the rows on screen.
  const signalOf = await reviewSignals(supabase, ws, attention.slice(0, 10).flatMap((r) => (r.checkinId ? [r.checkinId] : []))).catch(() => new Map())
  const noIntake = list.filter((c) => !intakeDone.has(c.client_id)).length
  // Same rule as the Clients "Check-ins due" view: their check-in day has come, and no check-in or approved skip for that week.
  const settled = new Set([...checkins, ...(approvedSkips.data ?? [])].map((k) => `${k.client_id}|${k.week_start}`))
  const dueCount = list.filter((c) => checkinState(today, days.get(c.client_id) ?? DEFAULT_DAY, joined.get(c.client_id) ?? today, (w) => settled.has(`${c.client_id}|${w}`)).due).length
  const view = (k: string) => `/coach/${ws}/clients?view=${k}&from=today`
  const names = new Map(list.map((c) => [c.client_id, c.display_name]))
  const awaiting = new Set(reviews.filter((r) => names.has(r.client_id)).map((r) => r.client_id)).size
  type S = { client_id: string; session_name: string; local_date: string; local_time: string | null; moved: boolean }
  const upcoming = ((sessions.data ?? []) as S[]).filter((x) => names.has(x.client_id))
    .sort((a, b) => a.local_date.localeCompare(b.local_date) || (a.local_time ?? '').localeCompare(b.local_time ?? '')).slice(0, 12)
  const byDay = [...new Set(upcoming.map((x) => x.local_date))]

  const todos: { icon: IconName; title: string; count: number; href: string }[] = [
    { icon: 'clock', title: 'Check-ins due', count: dueCount, href: view('due') },
    { icon: 'shield', title: 'Data requests', count: requests.count ?? 0, href: `/coach/${ws}/requests` },
    { icon: 'calendar', title: 'Skip requests', count: skips.data?.length ?? 0, href: `/coach/${ws}/checkins?view=skips` },
    { icon: 'users', title: 'Starting answers missing', count: noIntake, href: view('nointake') },
    { icon: 'mail', title: 'Open invitations', count: invites.count ?? 0, href: `/coach/${ws}/invite` },
    { icon: 'clipboard', title: 'Planned clients to invite', count: planned.count ?? 0, href: `/coach/${ws}/invite` },
  ].filter((t) => t.count > 0) as { icon: IconName; title: string; count: number; href: string }[]

  const signals = sigRows.filter((g) => names.has(g.client_id) && (g.status === 'open' || (g.snoozed_until !== null && g.snoozed_until <= today)))
  const byClient = [...new Set(signals.map((g) => g.client_id))].map((id) => ({ id, name: names.get(id)!, items: signals.filter((g) => g.client_id === id) }))
    .sort((a, b) => (b.items.some((g) => g.kind === 'concern') ? 1 : 0) - (a.items.some((g) => g.kind === 'concern') ? 1 : 0) || b.items.length - a.items.length || a.name.localeCompare(b.name))
  const lastChecked = sigRows.reduce<string | null>((m, g) => (!m || g.last_seen > m ? g.last_seen : m), null)
  const reviewMode = !!ai && sp.attn === 'review'
  const keep = `${range !== '8' ? `range=${range}&` : ''}${reviewMode ? 'attn=review&' : ''}`
  // Quick look at one client from the attention queue, without leaving Today.
  const pvId = sp.preview && uuid.safeParse(sp.preview).success && names.has(sp.preview) ? sp.preview : null
  const sideLabel = (g: Sig) => (g.owner_side === 'coach' ? 'Awaiting coach' : 'Awaiting client')
  let previewEl: React.ReactNode = null
  if (pvId) {
    const { data: pc } = await supabase.from('client_profiles').select('id, display_name, archived_at, created_at, checkin_day').eq('workspace_id', ws).eq('id', pvId).maybeSingle()
    if (pc) {
      const row = await loadClientRow(supabase, ws, pc as ProfileClient, today, tz)
      previewEl = <ClientPreview supabase={supabase} ws={ws} row={row} today={today} units={workspace.units} closeHref={`/coach/${ws}${keep ? `?${keep.slice(0, -1)}` : ''}`} ai={!!ai} />
    }
  }

  const firstReview = [...reviews].sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))[0]
  // A failed read hides the list rather than telling an established coach to start again.
  const start = everInvited.error || everAssigned.error || everReplied.error ? null : startSteps(ws, {
    invited: !!everInvited.data.length, joined: profiles.map((p) => p.id), assigned: !!everAssigned.data.length, replied: !!everReplied.data.length, waiting: firstReview?.checkin_id ?? null })
  const n = reviews.length
  const headline = n ? `${n} check-in${n === 1 ? '' : 's'} waiting` : 'No check-ins waiting'

  return (
    <div className="today">
      <header className="welcome" aria-labelledby="today-h">
        <div className="wtext">
          <h1 id="today-h"><span className="sr">Today: </span>{headline}{overdue ? <span className="hl-late"><span className="sr">, </span>{overdue} overdue</span> : null}</h1>
          <p className="wsub">{longDate(today)}</p>
        </div>
        <div className="wacts">
          <Link className="btn secondary" href={`/coach/${ws}/invite`}>Invite client</Link>
          {firstReview ? <Link className="btn" href={`/coach/${ws}/review/${firstReview.checkin_id}`}>Start reviewing</Link> : null}
        </div>
      </header>

      {requests.count ? (
        <p className="card notice"><strong>{requests.count === 1 ? '1 data request' : `${requests.count} data requests`}</strong> from clients need a reply within one month. <Link href={`/coach/${ws}/requests`}>See requests</Link></p>
      ) : null}

      {start ? <GetStarted steps={start} /> : null}

      <div className="todaygrid">
        <div className="todaymain">
          <section className="card panel attnpanel" aria-labelledby="attn-h">
            <header className="panelbar">
              <h2 id="attn-h">Needs your attention</h2>
              {ai ? (
                <nav className="segl" aria-label="Show">
                  <Link href={`/coach/${ws}${range !== '8' ? `?range=${range}` : ''}`} scroll={false} aria-current={!reviewMode ? 'page' : undefined}>All {attention.length}</Link>
                  <Link href={`/coach/${ws}?${range !== '8' ? `range=${range}&` : ''}attn=review`} scroll={false} aria-current={reviewMode ? 'page' : undefined}>Needs review {byClient.length}</Link>
                </nav>
              ) : attention.length ? <span className="tcount">{attention.length}</span> : null}
              {!reviewMode ? <Link className="small" href={view('needsyou')}>Open as a list</Link> : null}
            </header>
            {reviewMode ? (
              <>
                <p className="small muted panelnote">Signals from fixed rules over your records: adherence drops, possible plateaus, quiet spells, overdue check-ins and check-ins that mention pain. {byClient.length} client{byClient.length === 1 ? '' : 's'}, {signals.length} signal{signals.length === 1 ? '' : 's'}. Marking one reviewed does not reply to a check-in.</p>
                {!byClient.length ? (
                  <EmptyState icon="checkCircle" title="Nothing to review">
                    <p>{lastChecked ? 'No open signals. Snoozed and dismissed ones come back only if something new happens.' : 'Not checked yet. Signals are checked each morning, or check now.'}</p>
                  </EmptyState>
                ) : (
                  <ul className="aisig">
                    {byClient.map((c) => (
                      <li key={c.id}>
                        <span className="avatar" aria-hidden="true">{initials(c.name)}</span>
                        <div className="aiwho">
                          <Link href={`/coach/${ws}/clients/${c.id}`}>{c.name}</Link>
                          <ul className="aireasons">
                            {c.items.map((g) => (
                              <li key={g.id}>
                                <span><strong>{g.title}</strong> <span className={`sbadge ${g.kind === 'concern' ? 'overdue' : g.kind === 'plateau' ? 'pending' : g.owner_side === 'coach' ? 'pending' : 'skip'}`}>{g.kind === 'concern' || g.kind === 'plateau' ? 'For your review' : sideLabel(g)}</span> <span className="small muted">{label(g.observed_on)}</span></span>
                                <span className="aiwhy">{g.detail}</span>
                                <span className="airow">
                                  <Link className="btn small secondary" id={`pv-${c.id}`} href={`/coach/${ws}?${keep}preview=${c.id}`} scroll={false} aria-label={`Preview ${c.name}`}>Preview</Link>
                                  {g.evidence.map((e) => <Link key={e.href} className="small" href={e.href}>{e.label}</Link>)}
                                  <SignalActions ws={ws} id={g.id} today={today} label={`${g.title}, ${c.name}`} />
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="panelfoot"><span className="small muted">{lastChecked ? `Last checked ${ago(lastChecked, now)}` : 'Not checked yet'}</span> <CheckNow ws={ws} /></p>
              </>
            ) : !list.length ? (
              <EmptyState photo="together" icon="userPlus" title="No clients yet" action={start ? undefined : <Link className="btn" href={`/coach/${ws}/invite`}>Invite your first client</Link>}>
                <p>Clients you invite show up here when a check-in is waiting or they go quiet.</p>
              </EmptyState>
            ) : !attention.length ? (
              <EmptyState icon="checkCircle" title="Nobody needs you right now">
                <p>Every check-in has a reply and every client has logged this week.</p>
              </EmptyState>
            ) : (
              <ul className="attn">
                {attention.slice(0, 10).map((r) => {
                  // Waiting time first, then the one thing worth knowing before opening it.
                  const wait = r.checkinId ? r.reasons.find((x) => x.kind === 'overdue' || x.kind === 'waiting' || x.kind === 'draft') : undefined
                  const other = r.reasons.filter((x) => x !== wait).map((x) => x.text)
                  const signal = r.checkinId ? signalOf.get(r.checkinId)?.text ?? other[0] ?? `${r.client.daysLogged7} of the last 7 days logged` : other.join(' · ')
                  return (
                    <li key={r.client.id} className={wait?.kind === 'overdue' ? 'late' : undefined}>
                      <span className="avatar" aria-hidden="true">{initials(r.client.name)}</span>
                      <span className="attnwho">
                        <Link href={`/coach/${ws}/clients/${r.client.id}`} className="attnname">{r.client.name}</Link>
                        <span className="attnsig">{signal}</span>
                      </span>
                      {wait ? <span className={`attnwait ${TONE[wait.tone]}`}>{wait.text}</span> : null}
                      {r.checkinId
                        ? <Link className="btn small secondary" href={`/coach/${ws}/review/${r.checkinId}`}>Review<span className="sr"> {r.client.name}</span></Link>
                        : <Link className="btn small secondary" href={`/coach/${ws}/clients/${r.client.id}`} aria-label={`Open ${r.client.name}`}>Open</Link>}
                      <Link className="iconbtn" id={`pv-${r.client.id}`} href={`/coach/${ws}?${keep}preview=${r.client.id}`} scroll={false}
                        aria-label={`Preview ${r.client.name}`} title="Preview"><Icon name="panel" size={16} /></Link>
                    </li>
                  )
                })}
              </ul>
            )}
            {attention.length > 10 ? <p className="panelfoot"><Link href={view('needsyou')}>{attention.length - 10} more in Clients</Link></p> : null}
          </section>
        </div>

        <aside className="todayside" aria-label="Numbers, coming up and recent">
          <section className="statgrid stat5" aria-label="Key numbers">
            <Kpi label="Active clients" value={String(active)} sub={places ? `${Math.max(0, places - active)} of ${places} places free` : 'Today'}
              trend={weeks.map((w) => w.active)} delta={{ value: change(active, activeAgo), unit: 'count', vs: 'vs 4 weeks ago' }} href={`/coach/${ws}/clients`}
              define="Clients who have joined and are not archived, today." />
            <Kpi label="Awaiting feedback" value={String(awaiting)} sub={`${reviews.length} check-in${reviews.length === 1 ? '' : 's'}${overdue ? `, ${overdue} waiting ${OVERDUE_DAYS}+ days` : ', none overdue'}`} href={view('feedback')}
              define={`Clients with a check-in waiting for your reply (the Clients "Awaiting feedback" view). Overdue means waiting ${OVERDUE_DAYS} days or more.`} />
            <Kpi label="Check-in rate" value={pct(nowWk.checkinRate)} sub={`Week of ${label(nowWk.start)}`} trend={weeks.map((w) => w.checkinRate)}
              delta={{ value: change(nowWk.checkinRate, prevWk?.checkinRate ?? null), unit: 'pts', vs: 'vs week before' }} href={`/coach/${ws}/checkins?view=missing`}
              define="Share of clients active all week who sent that week's check-in." />
            <Kpi label="Days logged" value={pct(loggingNow)} sub="Last 7 days, all clients" trend={weeks.map((w) => w.loggingRate)}
              delta={{ value: change(loggingNow, nowWk.loggingRate), unit: 'pts', vs: 'vs last full week' }} href={`/coach/${ws}/clients?sort=logged`}
              define="Days with any entry, divided by 7 days for each active client." />
            <Kpi label="Workouts logged" value={String(workouts7)} sub="Last 7 days" trend={weeks.map((w) => w.workouts)}
              delta={{ value: workouts7 - workoutsPrev7, unit: 'count', vs: 'vs 7 days before' }} href={`/coach/${ws}/calendar`}
              define="Workouts clients logged, by the day they trained." />
          </section>

          <section className="card panel" aria-labelledby="todo-h">
            <header className="panelbar"><h2 id="todo-h">Also waiting</h2></header>
            {todos.length ? (
              <ul className="todos">
                {todos.map((t) => (
                  <li key={t.title}><Link href={t.href}><Icon name={t.icon} size={16} /><span>{t.title}</span><span className="tcount">{t.count}</span></Link></li>
                ))}
              </ul>
            ) : <p className="panelempty">Nothing else waiting: no data requests, skip requests or open invitations.</p>}
          </section>

          <section className="card panel" aria-labelledby="up-h">
            <header className="panelbar"><h2 id="up-h">Planned sessions</h2><span className="small muted">Next 7 days</span><Link className="small" href={`/coach/${ws}/calendar`}>Calendar</Link></header>
            {upcoming.length ? (
              <div className="agenda">
                {byDay.map((d) => (
                  <div key={d}>
                    <h3>{dayName(d, today)}</h3>
                    <ul>
                      {upcoming.filter((x) => x.local_date === d).map((x, i) => (
                        <li key={`${x.client_id}-${i}`}>
                          <time>{x.local_time ? x.local_time.slice(0, 5) : 'Any time'}</time>
                          <span><Link href={`/coach/${ws}/clients/${x.client_id}`}>{names.get(x.client_id)}</Link> · {x.session_name}{x.moved ? <span className="muted"> (moved)</span> : null}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : <p className="panelempty">No sessions planned this week. Set training days from a client&apos;s profile.</p>}
          </section>

          <section className="card panel" aria-labelledby="act-h">
            <header className="panelbar"><h2 id="act-h">Recent activity</h2><Link className="small" href={`/coach/${ws}/alerts`}>All alerts</Link></header>
            {activity.length ? (
              <ol className="timeline">
                {activity.map((a) => (
                  <li key={a.id} className={a.read_at ? undefined : 'new'}>
                    <span className="tlicon" aria-hidden="true"><Icon name={KINDS[a.kind]?.icon ?? 'bell'} size={14} /></span>
                    <span>{a.read_at ? null : <span className="sr">New: </span>}{alertText(a.kind, a.name, a.week)}<time dateTime={a.created_at}>{ago(a.created_at, now)}</time></span>
                  </li>
                ))}
              </ol>
            ) : <p className="panelempty">Check-ins, skip requests and new clients appear here as they happen.</p>}
          </section>
        </aside>

        <section className="card panel todaychart" aria-labelledby="adh">
          <header className="panelbar">
            <h2 id="adh">Client adherence</h2>
            <nav className="segl" aria-label="Weeks shown">
              {RANGES.map((r) => <Link key={r} href={`/coach/${ws}?range=${r}`} aria-current={r === range ? 'page' : undefined} scroll={false}>{r}w</Link>)}
            </nav>
          </header>
          <p className="small muted panelnote">Last {WEEKS} full weeks: share of active clients who sent their check-in, and share of days with any entry.</p>
          {active || profiles.length ? (
            <AdherenceChart names={['Check-ins sent', 'Days logged']}
              points={weeks.map((w) => ({ label: label(w.start), a: w.checkinRate, b: w.loggingRate }))} />
          ) : <p className="empty">The chart fills in once your first client starts logging.</p>}
        </section>
      </div>
      {previewEl}
    </div>
  )
}
