'use client'
import { useState, useTransition } from 'react'
import { requestCode, verifyCode, type Verified } from '@/app/actions/auth'

// Two steps: email, then the emailed code (Supabase sends 6 to 10 digits, set in the dashboard). Used to set up an account from an
// invitation, and to create or reset a password.
export function CodeSignIn({ onSignedIn }: { onSignedIn: (email: string, r: Verified) => void }) {
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const send = (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    start(async () => {
      const r = await requestCode(email)
      if (!r.ok) return setMsg(r.error)
      setStep('code')
    })
  }
  const check = (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    start(async () => {
      const r = await verifyCode(email, code)
      if (!r.ok) return setMsg(r.error)
      onSignedIn(email, r)
    })
  }

  return step === 'email' ? (
    <form onSubmit={send} className="card" noValidate>
      <label htmlFor="email">Email address</label>
      <input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby="email-msg" />
      <p id="email-msg" role="alert">{msg}</p>
      <button className="btn" disabled={pending} type="submit">{pending ? 'Sending…' : 'Email me a code'}</button>
    </form>
  ) : (
    <form onSubmit={check} className="card" noValidate>
      <p>If {email} has an account or an invitation, we've sent it a code. It expires in a few minutes. Not there? Look in your Junk or Spam folder.</p>
      <label htmlFor="code">Code</label>
      <input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6,10}" maxLength={10} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-describedby="code-msg" />
      <p id="code-msg" role="alert">{msg}</p>
      <button className="btn" disabled={pending} type="submit">{pending ? 'Checking…' : 'Continue'}</button>{' '}
      <button className="link" type="button" onClick={() => { setStep('email'); setCode(''); setMsg(null) }}>Use a different email</button>
    </form>
  )
}
