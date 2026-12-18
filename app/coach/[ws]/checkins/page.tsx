import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { splitQueue, missingFor, hoursSince, VIEWS, REASONS, OVERDUE_DAYS, type View, type QueueCheckin, type SkipRow } from '@/lib/app/queue'
import { SkipDecision } from './SkipDecision'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null)
const waited = (h: number) => (h < 1 ? 'just now' : h < 24 ? `${Math.floor(h)} h ago` : `${Math.floor(h / 24)} d ago`)

type Raw = {
  id: string; client_id: string; week_start: string; submitted_at: string
  client_profiles: { display_name: string } | { display_name: string }[] | null
  checkin_reviews: { reviewed_at: string; acknowledged_at: string | null } | { reviewed_at: string; acknowledged_at: string | null }[] | null
  review_drafts: { updated_at: string } | { updated_at: string }[] | null
  client_actions: { completed_at: string | null }[] | null
}

export default async function Checkins({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ view?: string }> }) {
  const { ws } = await params
  const { view: asked } = await searchParams
  const view: View = VIEWS.some((v) => v.key === asked) ? (asked as View) : 'waiting'
  const { supabase, today } = await loadCoach(ws)
  const lastWeek = addDays(weekStart(today), -7)
  const since = addDays(weekStart(today), -56)

  const [checkins, skips, clients] = await Promise.all([
    supabase.from('weekly_checkins')
      .select('id, client_id, week_start, submitted_at, client_profiles(display_name), checkin_reviews(reviewed_at, acknowledged_at), review_drafts(updated_at), client_actions(completed_at)')
      .eq('workspace_id', ws).gte('week_start', since).order('submitted_at', { ascending: false }).limit(500),
    supabase.from('checkin_skip_requests').select('id, client_id, week_start, reason, status, requested_at, client_profiles(display_name)')
      .eq('workspace_id', ws).gte('week_start', since).order('requested_at', { ascending: false }).limit(200),
    supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).is('archived_at', null).order('display_name').limit(1000),
  ])
  if (checkins.error || skips.error || clients.error) throw new Error('load_failed')

  const rows: QueueCheckin[] = ((checkins.data ?? []) as unknown as Raw[]).map((c) => {
    const r = one(c.checkin_reviews), d = one(c.review_drafts)
    return {
      id: c.id, client_id: c.client_id, week_start: c.week_start, submitted_at: c.submitted_at,
      name: one(c.client_profiles)?.display_name ?? 'Client', reviewed_at: r?.reviewed_at ?? null, acknowledged_at: r?.acknowledged_at ?? null,
      draft_at: d?.updated_at ?? null, actions_total: c.client_actions?.length ?? 0, actions_done: (c.client_actions ?? []).filter((a) => a.completed_at).length,
    }
  })
  const skipRows: SkipRow[] = (skips.data ?? []).map((s) => ({
    id: s.id, client_id: s.client_id, week_start: s.week_start, reason: s.reason, status: s.status, requested_at: s.requested_at,
    name: one(s.client_profiles as unknown as { display_name: string } | null)?.display_name ?? 'Client',
  }))
  const q = splitQueue(rows)
  const missing = missingFor(lastWeek, (clients.data ?? []).map((c) => ({ id: c.id, name: c.display_name })), rows, skipRows)
  const pendingSkips = skipRows.filter((s) => s.status === 'pending')
  const counts: Record<View, number> = { waiting: q.waiting.length, drafts: q.drafts.length, reviewed: q.reviewed.length, missing: missing.length, skips: pendingSkips.length }
  const now = new Date()

  const Item = ({ r, children }: { r: QueueCheckin; children: React.ReactNode }) => (
    <li>
      <Link className="qrow" href={`/coach/${ws}/review/${r.id}`}>
        <span className="avatar sm" aria-hidden="true">{r.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
        <span className="qmain"><strong>{r.name}</strong><span className="small muted">Week of {label(r.week_start)}</span></span>
        <span className="qside">{children}</span>
      </Link>
    </li>
  )

  return (
    <>
      <h1>Check-ins</h1>
      <p className="muted" style={{ marginTop: -6 }}>Everything your clients have sent over the last eight weeks, and who hasn't sent last week's yet.</p>
      <nav className="segtabs" aria-label="Filter check-ins">
        {VIEWS.map((v) => (
          <Link key={v.key} href={`/coach/${ws}/checkins${v.key === 'waiting' ? '' : `?view=${v.key}`}`} aria-current={view === v.key ? 'page' : undefined}>
            {v.label}{v.key !== 'reviewed' ? <span className={`count ${counts[v.key] ? '' : 'zero'}`}>{counts[v.key]}</span> : null}
          </Link>
        ))}
      </nav>

      <section className="card">
        {view === 'waiting' ? (
          !q.waiting.length ? <p className="empty">You're all caught up. New check-ins appear here as soon as they arrive.</p> : (
            <ul className="queue">{q.waiting.map((r) => {
              const h = hoursSince(r.submitted_at, now)
              return <Item key={r.id} r={r}>{h >= OVERDUE_DAYS * 24 ? <span className="pill warn">Waiting {waited(h)}</span> : <span className="small muted">Sent {waited(h)}</span>}<span className="btn small">Review</span></Item>
            })}</ul>
          )
        ) : view === 'drafts' ? (
          !q.drafts.length ? <p className="empty">No drafts. A reply you start and leave shows up here.</p> : (
            <ul className="queue">{q.drafts.map((r) => (
              <Item key={r.id} r={r}><span className="small muted">Saved {waited(hoursSince(r.draft_at!, now))}</span><span className="btn small secondary">Continue</span></Item>
            ))}</ul>
          )
        ) : view === 'reviewed' ? (
          !q.reviewed.length ? <p className="empty">Replies you send appear here.</p> : (
            <ul className="queue">{q.reviewed.map((r) => (
              <Item key={r.id} r={r}>
                {r.actions_total ? <span className="small muted">{r.actions_done}/{r.actions_total} actions done</span> : null}
                <span className={`pill ${r.acknowledged_at ? '' : 'grey'}`}>{r.acknowledged_at ? 'Read' : 'Not read yet'}</span>
              </Item>
            ))}</ul>
          )
        ) : view === 'missing' ? (
          <>
            <p className="small muted" style={{ marginTop: 0 }}>Active clients who haven't sent the check-in for the week of {label(lastWeek)}. Approved skips are left out.</p>
            {!missing.length ? <p className="empty">Everyone is in for that week.</p> : (
              <ul className="queue">{missing.map((m) => (
                <li key={m.id}>
                  <Link className="qrow" href={`/coach/${ws}/clients/${m.id}`}>
                    <span className="avatar sm" aria-hidden="true">{m.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
                    <span className="qmain"><strong>{m.name}</strong><span className="small muted">Not sent yet</span></span>
                    <span className="qside">{m.skipPending ? <span className="pill warn">Asked to skip</span> : null}</span>
                  </Link>
                </li>
              ))}</ul>
            )}
          </>
        ) : (
          <>
            {!skipRows.length ? <p className="empty">No skip requests. Clients can ask to skip a week from their check-in page.</p> : (
              <ul className="queue">{skipRows.map((s) => (
                <li key={s.id} className="qrow static">
                  <span className="avatar sm" aria-hidden="true">{s.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
                  <span className="qmain"><strong>{s.name}</strong><span className="small muted">Week of {label(s.week_start)} · {REASONS[s.reason] ?? s.reason}</span></span>
                  <span className="qside">
                    {s.status === 'pending' ? <SkipDecision ws={ws} id={s.id} name={s.name} />
                      : <span className={`pill ${s.status === 'approved' ? '' : 'grey'}`}>{s.status === 'approved' ? 'Approved' : s.status === 'declined' ? 'Declined' : 'Withdrawn'}</span>}
                  </span>
                </li>
              ))}</ul>
            )}
          </>
        )}
      </section>
    </>
  )
}
