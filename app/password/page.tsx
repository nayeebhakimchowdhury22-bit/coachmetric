import { redirect } from 'next/navigation'
import { userClient } from '@/lib/supabase/server'
import { AuthFrame } from '@/components/AuthFrame'
import { CreatePassword } from './CreatePassword'

export const dynamic = 'force-dynamic'

// For someone signed in who has no password yet. Anyone who has one changes it through /reset, which checks their email.
export default async function Password() {
  const supabase = await userClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims?.sub) redirect('/sign-in')
  const has = await supabase.rpc('has_password')
  if (has.data !== false) redirect('/home')
  return (
    <AuthFrame title="Create your password" intro={<p>You’ll sign in with your email and this password from now on, instead of an emailed code.</p>}>
      <CreatePassword email={String(data.claims.email ?? '')} />
    </AuthFrame>
  )
}
