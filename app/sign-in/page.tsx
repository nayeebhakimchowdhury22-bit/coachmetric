'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { signIn } from '@/app/actions/auth'
import { AuthFrame } from '@/components/AuthFrame'
import { PasswordField } from '@/components/PasswordField'

// Coaches and clients sign in with their email and password, and stay signed in on that device until they sign out.
export default function SignIn() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    start(async () => {
      const r = await signIn(email, password)
      if (!r.ok) return setMsg(r.error)
      router.replace('/home')
    })
  }

  return (
    <AuthFrame mood="coach" eyebrow="Welcome back" title="Sign in" intro={<p>You’ll stay signed in on this device.</p>}>
      <form onSubmit={submit} className="card" noValidate>
        <label htmlFor="email">Email address</label>
        <input id="email" name="email" type="email" autoComplete="username" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby="signin-msg" />
        <PasswordField id="password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" describedBy="signin-msg" />
        <p id="signin-msg" role="alert">{msg}</p>
        <button className="btn" disabled={pending} type="submit">{pending ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p><Link href="/reset">Forgotten your password, or need to create one?</Link></p>
      <p className="small">New coach? <Link href="/start">Join now</Link>, it’s free for up to 5 clients. New client? Use the invitation link your coach sent you.</p>
    </AuthFrame>
  )
}
