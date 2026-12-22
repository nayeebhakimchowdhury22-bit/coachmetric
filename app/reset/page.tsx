'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { AuthFrame } from '@/components/AuthFrame'
import { CodeSignIn } from '@/components/CodeSignIn'
import { PasswordForm } from '@/components/PasswordForm'

// Forgotten password, a change of password, or a first one for someone who joined before passwords:
// prove the inbox with an emailed code, then choose a new password.
export default function Reset() {
  const router = useRouter()
  const [account, setAccount] = useState<{ email: string; totp: boolean } | null>(null)
  return (
    <AuthFrame title={account ? 'Choose your password' : 'Create or reset your password'}
      intro={<p>{account ? 'You’ll use it with your email address from now on. Your other devices will be signed out.' : 'We’ll email you a one-time code to check it’s you.'}</p>}>
      {account
        ? <PasswordForm email={account.email} needsAuthenticator={account.totp} onDone={() => router.replace('/home')} />
        : <CodeSignIn onSignedIn={(email, r) => setAccount({ email, totp: r.needsAuthenticator })} />}
      {account ? null : <p className="small"><Link href="/sign-in">Back to sign in</Link></p>}
    </AuthFrame>
  )
}
