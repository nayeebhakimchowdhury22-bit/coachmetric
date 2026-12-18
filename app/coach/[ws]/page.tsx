import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { currentUserId, userClient } from '@/lib/supabase/server'
import { revokeInvitation } from '@/app/actions/invitations'
import { SignOut } from '@/components/SignOut'
import { InviteForm } from './InviteForm'

export const dynamic = 'force-dynamic'

export default async function Coach({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  if (!z.uuid().safeParse(ws).success) notFound()
  if (!(await currentUserId())) redirect('/sign-in')
  const supabase = await userClient()
  // Changing the id in the address gets nothing back: row-level security filters by membership.
  const { data: workspace } = await supabase.from('workspaces').select('id, name').eq('id', ws).maybeSingle()
  if (!workspace) notFound()
  const [{ data: clients }, { data: invites }] = await Promise.all([
    supabase.from('client_profiles').select('id, display_name, archived_at').eq('workspace_id', ws).order('display_name').limit(100),
    supabase.from('invitations').select('id, email, expires_at').eq('workspace_id', ws).is('consumed_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(50),
  ])
  return (
    <main>
      <h1>{workspace.name}</h1>
      <h2>Clients</h2>
      {clients?.length ? (
        <ul className="list">{clients.map((c) => <li key={c.id}>{c.display_name}{c.archived_at ? ' (archived)' : ''}</li>)}</ul>
      ) : <p>No clients yet. Invite your first one below.</p>}
      <InviteForm workspaceId={ws} />
      <h2>Open invitations</h2>
      {invites?.length ? (
        <ul className="list">
          {invites.map((i) => (
            <li key={i.id}>
              {i.email} <span className="small">expires {new Date(i.expires_at).toLocaleDateString('en-GB')}</span>
              <form action={revokeInvitation.bind(null, ws, i.id)}><button className="link" type="submit">Revoke</button></form>
            </li>
          ))}
        </ul>
      ) : <p>None.</p>}
      <SignOut />
    </main>
  )
}
