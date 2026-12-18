import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { EmailReminders } from '@/components/EmailReminders'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function CoachToday({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const [queue, clients, reminders, requests] = await Promise.all([
    supabase.rpc('review_queue', { ws, max_rows: 20 }),
    supabase.rpc('coach_client_list', { ws, include_archived: false, after_name: null, after_id: null, page_size: 50 }),
    supabase.rpc('my_email_reminders'),
    supabase.from('rights_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).in('status', ['open', 'in_progress']),
  ])
  if (queue.error || clients.error) throw new Error('load_failed')
  type C = { client_id: string; display_name: string; days_logged_7: number; last_entry: string | null }
  const quiet = (clients.data as C[]).filter((c) => c.days_logged_7 === 0)

  return (
    <>
      <h1>Today</h1>
      {requests.count ? (
        <p className="card notice"><strong>{requests.count === 1 ? '1 data request' : `${requests.count} data requests`}</strong> from clients need a reply within one month. <Link href={`/coach/${ws}/requests`}>See requests</Link></p>
      ) : null}
      <h2>Check-ins to review</h2>
      {!queue.data?.length ? <p className="empty card">You're all caught up.</p> : (
        <ul className="list">
          {(queue.data as { checkin_id: string; display_name: string; week_start: string }[]).map((q) => (
            <li key={q.checkin_id}>
              <span><strong>{q.display_name}</strong> <span className="small muted">week of {label(q.week_start)}</span></span>
              <Link className="btn small" href={`/coach/${ws}/review/${q.checkin_id}`}>Review</Link>
            </li>
          ))}
        </ul>
      )}
      <h2>Not logged this week</h2>
      {!clients.data?.length ? (
        <p className="empty card">No clients yet. <Link href={`/coach/${ws}/invite`}>Invite your first client</Link>.</p>
      ) : !quiet.length ? <p className="empty card">Everyone has logged something in the last 7 days.</p> : (
        <ul className="list">
          {quiet.map((c) => (
            <li key={c.client_id}>
              <Link href={`/coach/${ws}/clients/${c.client_id}`}>{c.display_name}</Link>
              <span className="small muted">{c.last_entry ? `last entry ${label(c.last_entry)}` : 'no entries yet'}</span>
            </li>
          ))}
        </ul>
      )}
      <h2>Emails</h2>
      <EmailReminders initial={reminders.data !== false} label="Missed check-in alerts"
        hint="One email on Wednesday if any client hasn't sent last week's check-in. It never names the client." />
    </>
  )
}
