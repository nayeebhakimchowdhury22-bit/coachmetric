'use client'
import { useRouter } from 'next/navigation'
import { CodeSignIn } from '@/components/CodeSignIn'

export default function SignIn() {
  const router = useRouter()
  return (
    <main>
      <h1>Sign in</h1>
      <p>We'll email you a one-time code. No password needed.</p>
      <CodeSignIn purpose="sign-in" onSignedIn={() => router.replace('/home')} />
      <p>New client? Use the invitation link your coach sent you.</p>
    </main>
  )
}
