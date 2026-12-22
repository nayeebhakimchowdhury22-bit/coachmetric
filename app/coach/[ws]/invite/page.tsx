import { loadCoach } from '@/lib/app/context'
import { revokeInvitation } from '@/app/actions/invitations'
import Link from 'next/link'
import { InviteForm } from './InviteForm'
import { PlannedList } from './PlannedList'
import { emailSchema } from '@/lib/validation'
import { dayName } from '@/lib/app/checkin-day'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

export default async function Invite({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ email?: string }> }) {
  const { ws } = await params
  const again = emailSchema.safeParse((await searchParams).email ?? '')
  const { supabase } = await loadCoach(ws)
  const { data: invites, error } = await supabase.from('invitations').select('id, email, expires_at, checkin_day').eq('workspace_id', ws)
    .is('consumed_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(50)
  if (error) throw new Error('load_failed')
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const [planned, importsOn, recent] = await Promise.all([
    supabase.from('planned_clients').select('id, display_name, email').eq('workspace_id', ws).order('display_name').limit(200),
    supabase.rpc('imports_on'),
    supabase.from('invitations').select('id, email, created_at, expires_at, consumed_at, revoked_at').eq('workspace_id', ws)
      .gte('created_at', since).order('created_at', { ascending: false }).limit(100),
  ])
  const nowIso = new Date().toISOString()
  const status = (i: { consumed_at: string | null; revoked_at: string | null; expires_at: string }) =>
    i.consumed_at ? 'Joined' : i.revoked_at ? 'Revoked' : i.expires_at < nowIso ? 'Expired' : 'Open'
  const closed = (recent.data ?? []).filter((i) => status(i) !== 'Open')
  // Only offer "send again" when that person has no newer invitation that's open or used.
  const settled = new Set((recent.data ?? []).filter((i) => status(i) === 'Open' || status(i) === 'Joined').map((i) => i.email))
  return (
    <>
      <PageHeader title="Invite clients" sub="Adults only. Each link works once and expires after 7 days." />
      <div className="twopane">
      <div>
      <InviteForm key={again.success ? again.data : ''} workspaceId={ws} defaultEmail={again.success ? again.data : ''} />
      {importsOn.data === true ? <p className="small"><Link href={`/coach/${ws}/import`}>Import a client list from a spreadsheet</Link></p> : null}
      {planned.data?.length ? (
        <>
          <h2>Planned clients</h2>
          <p className="small muted">From your imported list. Nobody has been emailed yet. Invite each person when you're ready.</p>
          <PlannedList ws={ws} people={planned.data} />
        </>
      ) : null}
      </div>
      <div>
      <h2 className="sechead">Open invitations</h2>
      {invites?.length ? (
        <ul className="list">
          {invites.map((i) => (
            <li key={i.id}>
              <span className="wrap">{i.email} <span className="small muted">checks in on {dayName(i.checkin_day)}s · expires {new Date(i.expires_at).toLocaleDateString('en-GB')}</span></span>
              <form action={revokeInvitation.bind(null, ws, i.id)}><button className="link" type="submit">Revoke</button></form>
            </li>
          ))}
        </ul>
      ) : <p className="card empty">None open. Invitations you send appear here until they're used or expire.</p>}
      {closed.length ? (
        <>
          <h2 className="sechead" style={{ marginTop: 20 }}>Last 30 days</h2>
          <ul className="list">
            {closed.map((i) => {
              const s = status(i)
              return (
                <li key={i.id}>
                  <span className="wrap">{i.email} <span className="small muted">sent {new Date(i.created_at).toLocaleDateString('en-GB')}</span></span>
                  <span className="row" style={{ gap: 10 }}>
                    <span className={`pill ${s === 'Joined' ? '' : s === 'Expired' ? 'warn' : 'grey'}`}>{s}</span>
                    {s !== 'Joined' && !settled.has(i.email) ? <Link className="link" href={`/coach/${ws}/invite?email=${encodeURIComponent(i.email)}`}>Send again</Link> : null}
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      ) : null}
      </div>
      </div>
    </>
  )
}
