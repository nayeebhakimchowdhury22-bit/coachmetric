import { redirect } from 'next/navigation'
import { currentUserId, userClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const uid = await currentUserId()
  if (!uid) redirect('/sign-in')
  const supabase = await userClient()
  // Row-level security decides what comes back; the page never filters by tenant itself.
  const { data: workspaces, error } = await supabase.from('workspaces').select('id, name').limit(20)
  return (
    <main>
      <h1>Your workspaces</h1>
      {error ? <p role="alert">We couldn't load your workspaces. Try again.</p> : null}
      {workspaces?.length ? (
        workspaces.map((w) => (
          <div className="card" key={w.id}>{w.name}</div>
        ))
      ) : (
        <p>You don't belong to a workspace yet. Ask your coach for an invitation.</p>
      )}
    </main>
  )
}
