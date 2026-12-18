'use client'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CodeSignIn } from '@/components/CodeSignIn'
import { redeemInvitation } from '@/app/actions/invitations'
import { tokenFromHash } from '@/lib/validation'
import { AuthFrame } from '@/components/AuthFrame'

// Opening this page does nothing on its own, so a mail scanner that follows the link
// cannot use up the invitation. Joining needs a code from the invited inbox and a POST.
export default function Join() {
  const router = useRouter()
  const [token, setToken] = useState<string | null | undefined>(undefined)
  const [step, setStep] = useState<'sign-in' | 'details'>('sign-in')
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
    <AuthFrame mood="client" eyebrow={step === 'sign-in' ? "You're invited · Step 1 of 2" : 'Almost there · Step 2 of 2'} title="Join your coach on CoachMetric">
      <div className="progress2" aria-hidden="true"><i className="on" /><i className={step === 'details' ? 'on' : ''} /></div>
      {step === 'sign-in' ? (
        <>
          <p>Use the email address your coach invited.</p>
          <CodeSignIn purpose="join" onSignedIn={() => setStep('details')} />
        </>
      ) : (
        <form className="card" onSubmit={submit} noValidate>
          <label htmlFor="name">Your name</label>
          <input id="name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
          <p />
          <label className="check"><input id="adult" type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> I confirm I am 18 or over.</label>
          <label className="check"><input id="notice" type="checkbox" checked={notice} onChange={(e) => setNotice(e.target.checked)} /> I have read the privacy notice explaining how my coach and CoachMetric use my information.</label>
          <p className="small">The approved privacy notice will be linked here before the pilot opens.</p>
          <p role="alert">{msg}</p>
          <button className="btn" disabled={pending} type="submit">{pending ? 'Joining…' : 'Join'}</button>
        </form>
      )}
    </AuthFrame>
  )
}
