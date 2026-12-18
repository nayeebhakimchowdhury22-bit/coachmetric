import { redirect } from 'next/navigation'
import { currentUserId, userClient } from '@/lib/supabase/server'
import { SignOut } from '@/components/SignOut'

export const dynamic = 'force-dynamic'

// Chooses where a signed-in person goes. Routing only: the database decides what they can see.
export default async function Home() {
  if (!(await currentUserId())) redirect('/sign-in')
  const supabase = await userClient()
  const { data: memberships, error } = await supabase.rpc('my_memberships')
  if (error) return <main><p role="alert">We couldn't load your account. Try again.</p></main>

  const owner = memberships?.find((m: { role: string }) => m.role === 'owner')
  if (owner?.needs_mfa) redirect('/mfa')
  if (owner) redirect(`/coach/${owner.workspace_id}`)

  const client = memberships?.find((m: { role: string }) => m.role === 'client')
  if (!client) {
    const { data: approved } = await supabase.rpc('has_coach_approval')
    if (approved) redirect('/welcome')
    return (
      <main>
        <h1>No coaching business yet</h1>
        <p>Your account isn't linked to a coach. Ask your coach to send you an invitation.</p>
        <SignOut />
      </main>
    )
  }
  return (
    <main>
      <h1>Welcome</h1>
      <p>You're a client of {client.workspace_name}. Daily check-ins, training and weekly reviews arrive in the next stage (P05).</p>
      <SignOut />
    </main>
  )
}
