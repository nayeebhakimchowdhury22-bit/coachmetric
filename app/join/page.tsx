'use client'
import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CodeSignIn } from '@/components/CodeSignIn'
import { redeemInvitation } from '@/app/actions/invitations'
import { tokenFromHash } from '@/lib/validation'
import { AuthFrame } from '@/components/AuthFrame'
import { PasswordForm } from '@/components/PasswordForm'

// Opening this page does nothing on its own, so a mail scanner that follows the link
// cannot use up the invitation. Joining needs a code from the invited inbox and a POST.
export default function Join() {
  const router = useRouter()
  const [token, setToken] = useState<string | null | undefined>(undefined)
  const [step, setStep] = useState<'sign-in' | 'password' | 'details'>('sign-in')
  const [account, setAccount] = useState({ email: '', totp: false })
  const [name, setName] = useState('')
  const [adult, setAdult] = useState(false)
  const [notice, setNotice] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    setToken(tokenFromHash(window.location.hash))
    // Remove the token from the address bar and history.
    history.replaceState(null, '', '/join')
  }, [])

  if (token === undefined) return <AuthFrame mood="client" title="Opening your invitation…"><p role="status">Loading…</p></AuthFrame>
  if (token === null)
    return (
      <AuthFrame mood="client" title="Invitation link not recognised">
        <p>Open the full link from your coach's email, or ask them to send a new one.</p>
      </AuthFrame>
    )

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    start(async () => {
      const r = await redeemInvitation({ token, name, adult, noticeAccepted: notice })
      if (!r.ok) return setMsg(r.error)
      router.replace('/home')
    })
  }

  return (
    <AuthFrame mood="client" eyebrow={step === 'details' ? 'Almost there · Step 3 of 3' : "You're invited"} title="Join your coach on CoachMetric">
      <div className="progress2" aria-hidden="true"><i className="on" /><i className={step !== 'sign-in' ? 'on' : ''} /><i className={step === 'details' ? 'on' : ''} /></div>
      {step === 'sign-in' ? (
        <>
          <p>Use the email address your coach invited.</p>
          {/* Someone who already has a password (coached here before) skips that step. */}
          <CodeSignIn onSignedIn={(email, r) => { setAccount({ email, totp: r.needsAuthenticator }); setStep(r.needsPassword ? 'password' : 'details') }} />
        </>
      ) : step === 'password' ? (
        <PasswordForm email={account.email} needsAuthenticator={account.totp} submitLabel="Save and continue" onDone={() => setStep('details')} />
      ) : (
        <form className="card" onSubmit={submit} noValidate>
          <label htmlFor="name">Your name</label>
          <input id="name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
          <p />
          <label className="check"><input id="adult" type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> I confirm I am 18 or over.</label>
          <label className="check"><input id="notice" type="checkbox" checked={notice} onChange={(e) => setNotice(e.target.checked)} /> I have read the <Link href="/privacy" target="_blank">privacy notice</Link> explaining how my coach and CoachMetric use my information.</label>
          <p role="alert">{msg}</p>
          <button className="btn" disabled={pending} type="submit">{pending ? 'Joining…' : 'Join'}</button>
        </form>
      )}
    </AuthFrame>
  )
}
