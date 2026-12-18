import { loadCoach } from '@/lib/app/context'
import { revokeInvitation } from '@/app/actions/invitations'
import { SignOut } from '@/components/SignOut'
import Link from 'next/link'
import { InviteForm } from './InviteForm'
import { PlannedList } from './PlannedList'

export const dynamic = 'force-dynamic'

export default async function Invite({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const { data: invites, error } = await supabase.from('invitations').select('id, email, expires_at').eq('workspace_id', ws)
    .is('consumed_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(50)
  if (error) throw new Error('load_failed')
  const [planned, importsOn] = await Promise.all([
    supabase.from('planned_clients').select('id, display_name, email').eq('workspace_id', ws).order('display_name').limit(200),
    supabase.rpc('imports_on'),
  ])
  return (
    <>
      <h1>Invite clients</h1>
      <InviteForm workspaceId={ws} />
      {importsOn.data === true ? <p className="small"><Link href={`/coach/${ws}/import`}>Import a client list from a spreadsheet</Link></p> : null}
      {planned.data?.length ? (
        <>
          <h2>Planned clients</h2>
          <p className="small muted">From your imported list. Nobody has been emailed yet. Invite each person when you're ready.</p>
          <PlannedList ws={ws} people={planned.data} />
        </>
      ) : null}
      <h2>Open invitations</h2>
      {invites?.length ? (
        <ul className="list">
          {invites.map((i) => (
            <li key={i.id}>
              <span className="wrap">{i.email} <span className="small muted">expires {new Date(i.expires_at).toLocaleDateString('en-GB')}</span></span>
              <form action={revokeInvitation.bind(null, ws, i.id)}><button className="link" type="submit">Revoke</button></form>
            </li>
          ))}
        </ul>
      ) : <p className="empty">None open.</p>}
      <h2>Account</h2>
      <SignOut />
    </>
  )
}
