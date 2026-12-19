import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import {
  missingFor, hoursSince, viewRows, statusOf, medianReplyHours, nameMatches, pickRange, waitText,
  VIEWS, RANGES, REASONS, OVERDUE_DAYS, STATUS_LABEL, type View, type QueueCheckin, type SkipRow,
} from '@/lib/app/queue'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { Icon, type IconName } from '@/components/Icon'
import { SubmitOnChange } from '@/components/SubmitOnChange'
import { SkipDecision } from './SkipDecision'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayLabel = (iso: string, tz: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz })
const weekLabel = (d: string) => `${label(d)} to ${label(addDays(d, 6))}`
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null)
const ago = (h: number) => (h < 1 ? 'just now' : `${waitText(h)} ago`)
const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

type Raw = {
  id: string; client_id: string; week_start: string; submitted_at: string
  client_profiles: { display_name: string } | { display_name: string }[] | null
  checkin_reviews: { reviewed_at: string; acknowledged_at: string | null } | { reviewed_at: string; acknowledged_at: string | null }[] | null
  review_drafts: { updated_at: string } | { updated_at: string }[] | null
  client_actions: { completed_at: string | null }[] | null
}
type Search = { view?: string; q?: string; range?: string; order?: string }

export default async function Checkins({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<Search> }) {
  const { ws } = await params
  const sp = await searchParams
  const view: View = VIEWS.some((v) => v.key === sp.view) ? (sp.view as View) : 'waiting'
  const q = (sp.q ?? '').slice(0, 80)
  const range = pickRange(sp.range)
  const order = sp.order === 'oldest' || sp.order === 'newest' ? sp.order : null
  const { supabase, today, workspace } = await loadCoach(ws)
  const tz = workspace.time_zone
  const lastWeek = addDays(weekStart(today), -7)
  const since = addDays(weekStart(today), -7 * range.weeks)

  const [checkins, skips, clients, ever, form, invites] = await Promise.all([
    supabase.from('weekly_checkins')
      .select('id, client_id, week_start, submitted_at, client_profiles(display_name), checkin_reviews(reviewed_at, acknowledged_at), review_drafts(updated_at), client_actions(completed_at)')
      .eq('workspace_id', ws).gte('week_start', since).order('submitted_at', { ascending: false }).limit(1000),
    supabase.from('checkin_skip_requests').select('id, client_id, week_start, reason, status, requested_at, client_profiles(display_name)')
      .eq('workspace_id', ws).gte('week_start', since).order('requested_at', { ascending: false }).limit(300),
    supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).is('archived_at', null).order('display_name').limit(1000),
    supabase.from('weekly_checkins').select('id', { count: 'exact', head: true }).eq('workspace_id', ws),
    // Whether the coach has published their own weekly questions, for the empty states.
    supabase.from('questionnaires').select('name').eq('workspace_id', ws).eq('purpose', 'checkin').eq('status', 'published').order('published_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('invitations').select('id', { count: 'exact', head: true }).eq('workspace_id', ws)
      .is('consumed_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()),
  ])
  if (checkins.error || skips.error || clients.error) throw new Error('load_failed')

  const all: QueueCheckin[] = ((checkins.data ?? []) as unknown as Raw[]).map((c) => {
    const r = one(c.checkin_reviews), d = one(c.review_drafts)
    return {
      id: c.id, client_id: c.client_id, week_start: c.week_start, submitted_at: c.submitted_at,
      name: one(c.client_profiles)?.display_name ?? 'Client', reviewed_at: r?.reviewed_at ?? null, acknowledged_at: r?.acknowledged_at ?? null,
      draft_at: d?.updated_at ?? null, actions_total: c.client_actions?.length ?? 0, actions_done: (c.client_actions ?? []).filter((a) => a.completed_at).length,
    }
  })
  const allSkips: SkipRow[] = (skips.data ?? []).map((s) => ({
    id: s.id, client_id: s.client_id, week_start: s.week_start, reason: s.reason, status: s.status, requested_at: s.requested_at,
    name: one(s.client_profiles as unknown as { display_name: string } | null)?.display_name ?? 'Client',
  }))
  const roster = (clients.data ?? []).map((c) => ({ id: c.id, name: c.display_name }))
  const rows = all.filter((r) => nameMatches(r.name, q))
  const skipRows = allSkips.filter((s) => nameMatches(s.name, q))
  const missing = missingFor(lastWeek, roster, all, allSkips).filter((m) => nameMatches(m.name, q))
  const now = new Date()
  const pendingSkips = skipRows.filter((s) => s.status === 'pending')
  const counts: Record<View, number> = {
    all: rows.length, waiting: viewRows(rows, 'waiting', now).length, overdue: viewRows(rows, 'overdue', now).length,
    drafts: viewRows(rows, 'drafts', now).length, reviewed: viewRows(rows, 'reviewed', now).length, missing: missing.length, skips: pendingSkips.length,
  }
  const median = medianReplyHours(rows)
  const shown = viewRows(rows, view, now, order)

  // Links keep the search, range and order while switching tabs.
  const href = (v: View, extra: Partial<Search> = {}) => {
    const p = new URLSearchParams()
    if (v !== 'waiting') p.set('view', v)
    const qq = extra.q ?? q, rr = extra.range ?? (range.key === '8' ? '' : range.key), oo = extra.order ?? (order ?? '')
    if (qq) p.set('q', qq)
    if (rr) p.set('range', rr)
    if (oo) p.set('order', oo)
    const s = p.toString()
    return `/coach/${ws}/checkins${s ? `?${s}` : ''}`
  }
  const filtered = !!q || range.key !== '8' || !!order
  const formsLink = <Link className="btn secondary" href={`/coach/${ws}/forms`}><Icon name="check" size={18} /> Check-in questions</Link>
  const formLine = form.data
    ? <p>Clients answer your published form, “{form.data.name}”.</p>
    : <p>Clients answer the CoachMetric standard questions until you publish your own in Forms.</p>

  const header = (
    <PageHeader title="Check-ins"
      sub={`Weekly check-ins from your clients. A check-in waiting more than ${OVERDUE_DAYS} days for a reply is marked overdue.`}
      actions={formsLink} />
  )

  // Nobody to hear from yet: explain what has to happen first.
  if (!roster.length) {
    return (
      <>
        {header}
        <section className="card">
          <EmptyState icon="users" title="No clients yet"
            action={<><Link className="btn" href={`/coach/${ws}/invite`}><Icon name="userPlus" size={18} /> Invite a client</Link>{formsLink}</>}>
            <p>Check-ins appear here once a client joins and sends their first weekly check-in.</p>
            {invites.count ? <p>{invites.count === 1 ? '1 invitation is' : `${invites.count} invitations are`} waiting to be accepted.</p> : null}
            {formLine}
          </EmptyState>
        </section>
      </>
    )
  }

  const Stat = ({ v, icon, tone, title, value, sub }: { v: View; icon: IconName; tone: string; title: string; value: number; sub: string }) => (
    <Link className="statcard card" href={href(v)} aria-current={view === v ? 'true' : undefined}>
      <span className="stattop"><span className="chip" style={{ color: tone }}><Icon name={icon} size={18} /></span>{title}</span>
      <span className="statval">{value}</span>
      <span className="statsub">{sub}</span>
    </Link>
  )

  const Who = ({ id, name, to, sub }: { id: string; name: string; to: string; sub?: string }) => (
    <span className="who">
      <span className="avatar" aria-hidden="true">{initials(name)}</span>
      <Link href={to}><strong id={`n-${id}`}>{name}</strong>{sub ? <span className="small">{sub}</span> : null}</Link>
    </span>
  )

  const empty = (() => {
    if (q && !shown.length && view !== 'missing' && view !== 'skips') {
      return <EmptyState icon="search" title={`No check-ins match “${q}”`} action={<Link className="btn secondary" href={href(view, { q: '' })}>Clear search</Link>}>
        <p>Try another name, or look in a different tab or date range.</p></EmptyState>
    }
    if (!ever.count && (view === 'all' || view === 'waiting' || view === 'overdue')) {
      return <EmptyState icon="clipboard" title="No check-ins yet" action={formsLink}>
        <p>Clients send their first check-in after a full week with you. Check-ins are due each Monday, so the next ones are due on Monday {label(addDays(weekStart(today), 7))}.</p>
        {formLine}
      </EmptyState>
    }
    switch (view) {
      case 'waiting': return <EmptyState icon="checkCircle" title="You're all caught up."
        action={counts.drafts ? <Link className="btn secondary" href={href('drafts')}>Finish {counts.drafts === 1 ? '1 draft' : `${counts.drafts} drafts`}</Link> : null}>
        <p>New check-ins appear here as soon as they arrive.</p></EmptyState>
      case 'overdue': return <EmptyState icon="clock" title="Nothing overdue">
        <p>Every check-in in this range has had a reply, or arrived less than {OVERDUE_DAYS} days ago.</p></EmptyState>
      case 'drafts': return <EmptyState icon="edit" title="No drafts"><p>A reply you start and leave shows up here, so you can finish it later.</p></EmptyState>
      case 'reviewed': return <EmptyState icon="mail" title="No replies in this range"><p>Replies you send appear here, with whether the client has read them.</p></EmptyState>
      case 'all': return <EmptyState icon="calendar" title="No check-ins in this range"
        action={range.key !== '12' ? <Link className="btn secondary" href={href('all', { range: '12' })}>Show the last 12 weeks</Link> : null}>
        <p>Nothing was sent for these weeks.</p></EmptyState>
      default: return null
    }
  })()

  return (
    <>
      {header}

      <div className="statgrid stat5">
        <Stat v="waiting" icon="clipboard" tone="var(--t-blue)" title="To review" value={counts.waiting}
          sub={counts.overdue ? `${counts.overdue} overdue` : 'None overdue'} />
        <Stat v="overdue" icon="clock" tone="var(--t-rose)" title="Overdue" value={counts.overdue} sub={`Waiting ${OVERDUE_DAYS}+ days for a reply`} />
        <Stat v="drafts" icon="edit" tone="var(--t-violet)" title="Drafts" value={counts.drafts} sub="Replies you started" />
        <Stat v="reviewed" icon="checkCircle" tone="var(--em)" title="Replied" value={counts.reviewed}
          sub={median === null ? 'No replies in this range' : `Median reply time ${waitText(median)}`} />
        <Stat v="missing" icon="pause" tone="var(--t-amber)" title="Not in yet" value={counts.missing} sub={`For the week of ${label(lastWeek)}`} />
      </div>

      <form className="filterbar" method="get" action={`/coach/${ws}/checkins`} role="search" aria-label="Filter check-ins">
        {view !== 'waiting' ? <input type="hidden" name="view" value={view} /> : null}
        <div className="field grow">
          <label htmlFor="ck-q">Client</label>
          <span className="inputicon"><Icon name="search" size={16} /><input id="ck-q" name="q" type="search" defaultValue={q} placeholder="Search by name" maxLength={80} autoComplete="off" /></span>
        </div>
        <div className="field">
          <label htmlFor="ck-range">Date range</label>
          <select id="ck-range" name="range" defaultValue={range.key}>
            {RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ck-order">Order</label>
          <select id="ck-order" name="order" defaultValue={order ?? ''}>
            <option value="">Suggested</option>
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
          </select>
        </div>
        <button className="btn secondary" type="submit">Apply</button>
        {filtered ? <Link className="link clear" href={view === 'waiting' ? `/coach/${ws}/checkins` : `/coach/${ws}/checkins?view=${view}`}>Clear filters</Link> : null}
        <SubmitOnChange />
      </form>

      <nav className="stabs" aria-label="Check-in status">
        {VIEWS.map((v) => (
          <Link key={v.key} href={href(v.key)} aria-current={view === v.key ? 'page' : undefined}>
            {v.label}<span className={`tcount${v.key === 'overdue' && counts.overdue && view !== 'overdue' ? ' alert' : ''}`}>{counts[v.key]}</span>
          </Link>
        ))}
      </nav>

      <section className="card tablecard" aria-label={VIEWS.find((v) => v.key === view)!.label}>
        {view === 'missing' ? (
          !missing.length ? <EmptyState icon="checkCircle" title={q ? `No one matching “${q}” is missing` : 'Everyone is in'}>
            <p>Every active client has sent the check-in for the week of {label(lastWeek)}, or has an agreed skip.</p></EmptyState> : (
            <table className="dtable">
              <caption className="sr">Active clients who haven't sent the check-in for the week of {label(lastWeek)}. Approved skips are left out.</caption>
              <thead><tr><th scope="col">Client</th><th scope="col">Week</th><th scope="col">Status</th><th scope="col" className="actcell"><span className="sr">Action</span></th></tr></thead>
              <tbody>{missing.map((m) => (
                <tr key={m.id}>
                  <td className="first"><Who id={m.id} name={m.name} to={`/coach/${ws}/clients/${m.id}`} /></td>
                  <td data-label="Week">{weekLabel(lastWeek)}</td>
                  <td data-label="Status">{m.skipPending ? <span className="sbadge skip">Asked to skip</span> : <span className="sbadge missing">Not in yet</span>}</td>
                  <td className="actcell">{m.skipPending
                    ? <Link className="btn small secondary" href={href('skips')} aria-describedby={`n-${m.id}`}>Decide on skip</Link>
                    : <Link className="btn small secondary" href={`/coach/${ws}/clients/${m.id}`} aria-describedby={`n-${m.id}`}>Open client</Link>}</td>
                </tr>
              ))}</tbody>
            </table>
          )
        ) : view === 'skips' ? (
          !skipRows.length ? <EmptyState icon="pause" title="No skip requests"><p>Clients can ask to skip a week from their check-in page. Requests in this date range appear here.</p></EmptyState> : (
            <table className="dtable">
              <thead><tr><th scope="col">Client</th><th scope="col">Week</th><th scope="col">Reason</th><th scope="col">Asked</th><th scope="col" className="actcell">Decision</th></tr></thead>
              <tbody>{skipRows.map((s) => (
                <tr key={s.id}>
                  <td className="first"><Who id={s.id} name={s.name} to={`/coach/${ws}/clients/${s.client_id}`} /></td>
                  <td data-label="Week">{weekLabel(s.week_start)}</td>
                  <td data-label="Reason">{REASONS[s.reason] ?? s.reason}</td>
                  <td data-label="Asked">{dayLabel(s.requested_at, tz)}</td>
                  <td className="actcell">{s.status === 'pending' ? <SkipDecision ws={ws} id={s.id} name={s.name} />
                    : <span className={`sbadge ${s.status === 'approved' ? 'reviewed' : 'muted'}`}>{s.status === 'approved' ? 'Approved' : s.status === 'declined' ? 'Declined' : 'Withdrawn'}</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          )
        ) : !shown.length ? empty : (
          <table className="dtable">
            <thead><tr><th scope="col">Client</th><th scope="col">Week</th><th scope="col">Sent</th><th scope="col">Status</th><th scope="col">Follow-up</th><th scope="col" className="actcell"><span className="sr">Action</span></th></tr></thead>
            <tbody>{shown.map((r) => {
              const st = statusOf(r, now)
              const to = `/coach/${ws}/review/${r.id}`
              const waited = hoursSince(r.submitted_at, now)
              return (
                <tr key={r.id}>
                  <td className="first"><Who id={r.id} name={r.name} to={to} /></td>
                  <td data-label="Week">{weekLabel(r.week_start)}</td>
                  <td data-label="Sent">{dayLabel(r.submitted_at, tz)}<span className="cellsub">{ago(waited)}</span></td>
                  <td data-label="Status"><span className={`sbadge ${st}`}>{STATUS_LABEL[st]}</span></td>
                  <td data-label="Follow-up">{st === 'reviewed' ? (
                    <>{r.acknowledged_at ? 'Read by client' : 'Not read yet'}<span className="cellsub">{r.actions_total ? `${r.actions_done} of ${r.actions_total} actions done` : `Replied ${dayLabel(r.reviewed_at!, tz)}`}</span></>
                  ) : st === 'draft' ? <>Draft saved<span className="cellsub">{ago(hoursSince(r.draft_at!, now))}</span></>
                    : <>Waiting {waitText(waited)}<span className="cellsub">{st === 'overdue' ? 'Reply now to keep on track' : 'For your reply'}</span></>}</td>
                  <td className="actcell">
                    <Link className={`btn small${st === 'pending' || st === 'overdue' ? '' : ' secondary'}`} href={to} aria-describedby={`n-${r.id}`}>
                      {st === 'draft' ? 'Resume' : st === 'reviewed' ? 'View' : 'Review'}
                    </Link>
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        )}
      </section>
      <p className="small muted">{range.label}{q ? `, clients matching “${q}”` : ''}. Not in yet always shows the week of {label(lastWeek)}.</p>
    </>
  )
}
