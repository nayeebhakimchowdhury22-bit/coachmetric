'use client'
import { useRouter } from 'next/navigation'
import { CodeSignIn } from '@/components/CodeSignIn'
import { AuthFrame } from '@/components/AuthFrame'

export default function SignIn() {
  const router = useRouter()
  return (
    <AuthFrame mood="coach" eyebrow="Welcome back" title="Sign in" intro={<p>We'll email you a one-time code. No password needed.</p>}>
      <CodeSignIn purpose="sign-in" onSignedIn={() => router.replace('/home')} />
      <p className="small">New client? Use the invitation link your coach sent you.</p>
    </AuthFrame>
  )
}
