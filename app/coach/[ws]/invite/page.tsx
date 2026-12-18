import { loadCoach } from '@/lib/app/context'
import { revokeInvitation } from '@/app/actions/invitations'
import { SignOut } from '@/components/SignOut'
import { InviteForm } from './InviteForm'

export const dynamic = 'force-dynamic'

export default async function Invite({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const { data: invites, error } = await supabase.from('invitations').select('id, email, expires_at').eq('workspace_id', ws)
    .is('consumed_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(50)
  if (error) throw new Error('load_failed')
  return (
    <>
      <h1>Invite clients</h1>
      <InviteForm workspaceId={ws} />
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
