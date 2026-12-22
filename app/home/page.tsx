import { redirect } from 'next/navigation'
import { currentUserId, userClient } from '@/lib/supabase/server'
import { SignOut } from '@/components/SignOut'
import { AuthFrame } from '@/components/AuthFrame'

export const dynamic = 'force-dynamic'

// Chooses where a signed-in person goes. Routing only: the database decides what they can see.
export default async function Home({ searchParams }: { searchParams: Promise<{ later?: string }> }) {
  if (!(await currentUserId())) redirect('/sign-in')
  const supabase = await userClient()
  const [{ data: memberships, error }, password, { later }] = await Promise.all([supabase.rpc('my_memberships'), supabase.rpc('has_password'), searchParams])
  if (error) return <main><p role="alert">We couldn't load your account. Try again.</p></main>

  // Everyone signs in with a password. Someone still signed in from before there were any, or who left before
  // choosing theirs, creates it now. `later` is for a coach who has their authenticator app elsewhere.
  if (password.data === false && !later) redirect('/password')

  const owner = memberships?.find((m: { role: string }) => m.role === 'owner')
  if (owner?.needs_mfa) redirect('/mfa')
  if (owner) redirect(`/coach/${owner.workspace_id}`)

  const client = memberships?.find((m: { role: string }) => m.role === 'client')
  if (!client) {
    const { data: approved } = await supabase.rpc('has_coach_approval')
    if (approved) redirect('/welcome')
    return (
      <AuthFrame mood="client" title="No coaching business yet">
        <p>Your account isn't linked to a coach. Ask your coach to send you an invitation.</p>
        <SignOut />
      </AuthFrame>
    )
  }
  redirect(`/c/${client.workspace_id}`)
}
