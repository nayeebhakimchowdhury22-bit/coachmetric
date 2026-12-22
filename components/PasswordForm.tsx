'use client'
import Link from 'next/link'
import { useState, useTransition } from 'react'
import { setPassword } from '@/app/actions/auth'
import { PASSWORD_MIN } from '@/lib/validation'
import { PasswordField } from './PasswordField'

// Choose a password: the last step of setting up an account, and of a reset. Coaches who already have an
// authenticator app enter its code too, because Supabase will not change their password without it.
export function PasswordForm({ email, needsAuthenticator, submitLabel = 'Save password', onDone }: {
  email: string; needsAuthenticator: boolean; submitLabel?: string; onDone: () => void
}) {
  const [password, setValue] = useState('')
  const [totp, setTotp] = useState('')
  const [askTotp, setAskTotp] = useState(needsAuthenticator)
  const [msg, setMsg] = useState<string | null>(null)
  const [restart, setRestart] = useState(false)
  const [pending, start] = useTransition()

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    start(async () => {
      const r = await setPassword(password, askTotp ? totp : undefined)
      if (r.ok) return onDone()
      if (r.needsAuthenticator) setAskTotp(true)
      setRestart(!!r.restart)
      setMsg(r.error)
    })
  }

  return (
    <form className="card" onSubmit={save} noValidate>
      {/* Lets password managers save the new password against the right address. */}
      <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
      <PasswordField id="new-password" label="Choose a password" value={password} onChange={setValue} autoComplete="new-password" describedBy="pw-hint pw-msg" />
      <p id="pw-hint" className="small muted">At least {PASSWORD_MIN} characters. A few unrelated words work well.</p>
      {askTotp ? (
        <>
          <label htmlFor="pw-totp">6-digit code from your authenticator app</label>
          <input id="pw-totp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))} aria-describedby="pw-msg" />
        </>
      ) : null}
      <p id="pw-msg" role="alert">{msg}{restart ? <> <Link href="/reset">Email me a code</Link></> : null}</p>
      <button className="btn" disabled={pending} type="submit">{pending ? 'Saving…' : submitLabel}</button>
    </form>
  )
}
