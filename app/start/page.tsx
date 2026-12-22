'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { startCoachSignup } from '@/app/actions/coach'
import { verifyCode } from '@/app/actions/auth'
import { AuthFrame } from '@/components/AuthFrame'
import { PasswordForm } from '@/components/PasswordForm'

// "Join now": a coach creates their account. Business name and email, then the emailed code and a password; after that
// /home sends them to /welcome to create the workspace (free Starter plan) and set up their authenticator.
export default function Start() {
  const router = useRouter()
  const [step, setStep] = useState<'details' | 'code' | 'password'>('details')
  const [business, setBusiness] = useState('')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [totp, setTotp] = useState(false)
  const [pending, start] = useTransition()
  const [plan, setPlan] = useState<string | null>(null)
  useEffect(() => { const p = new URLSearchParams(location.search).get('plan'); if (p === 'pro' || p === 'elite') setPlan(p === 'pro' ? 'Pro' : 'Elite') }, [])

  const send = (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null)
    start(async () => {
      const r = await startCoachSignup(email, business)
      if (!r.ok) return setMsg(r.error)
      setStep('code')
    })
  }
  const check = (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null)
    start(async () => {
      const r = await verifyCode(email, code)
      if (!r.ok) return setMsg(r.error)
      // Someone who already has an account and a password is simply signed in.
      if (!r.needsPassword) return router.replace('/home')
      setTotp(r.needsAuthenticator)
      setStep('password')
    })
  }

  return (
    <AuthFrame mood="setup" eyebrow="Join CoachMetric" title="Create your coach account"
      intro={<p>Free for up to 5 clients, with every feature. No card needed. We email you a code once, then you choose a password.</p>}>
      {plan ? <p className="notice small">You’ll start free on Starter. Move up to {plan} in Settings, Billing when you need more than 5 client places.</p> : null}
      {step === 'details' ? (
        <form onSubmit={send} className="card" noValidate>
          <label htmlFor="business">Business name</label>
          <input id="business" autoComplete="organization" required maxLength={80} value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="As your clients know it" />
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby="start-msg" />
          <p id="start-msg" role="alert">{msg}</p>
          <button className="btn" disabled={pending} type="submit">{pending ? 'Sending…' : 'Join now'}</button>
          <p className="small muted">CoachMetric is for coaching adults (18 and over). By joining you agree to our <Link href="/terms" target="_blank">terms</Link> and confirm you’ve read our <Link href="/privacy" target="_blank">privacy notice</Link>.</p>
        </form>
      ) : step === 'password' ? (
        <PasswordForm email={email} needsAuthenticator={totp} onDone={() => router.replace('/home')} />
      ) : (
        <form onSubmit={check} className="card" noValidate>
          <p>We’ve sent a code to {email}. It expires in a few minutes.</p>
          <label htmlFor="code">Code</label>
          <input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6,10}" maxLength={10} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-describedby="code-msg" />
          <p id="code-msg" role="alert">{msg}</p>
          <button className="btn" disabled={pending} type="submit">{pending ? 'Checking…' : 'Continue'}</button>{' '}
          <button className="link" type="button" onClick={() => { setStep('details'); setCode(''); setMsg(null) }}>Change my details</button>
        </form>
      )}
      <p className="small">Already have an account? <Link href="/sign-in">Sign in</Link>. Joining as a client? Use the invitation link your coach sent you.</p>
    </AuthFrame>
  )
}
