'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { browserClient } from '@/lib/supabase/browser'
import { verifyAuthenticator } from '@/app/actions/auth'
import { AuthFrame } from '@/components/AuthFrame'

// Coach owners set up an authenticator app once, at registration. Until they do, the database gives them no
// owner access. Once it is verified they are not asked for a code again (see migration 0033).
export default function Mfa() {
  const router = useRouter()
  const [state, setState] = useState<'loading' | 'enrol'>('loading')
  const [factorId, setFactorId] = useState('')
  const [qr, setQr] = useState('')
  const [secret, setSecret] = useState('')
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    const sb = browserClient()
    ;(async () => {
      const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel()
      if (aal?.currentLevel === 'aal2') return router.replace('/home')
      const { data } = await sb.auth.mfa.listFactors()
      // Already set up: nothing to ask. (Someone who lands here by mistake goes straight on.)
      if (data?.totp?.some((f) => f.status === 'verified')) return router.replace('/home')
      const { data: en, error } = await sb.auth.mfa.enroll({ factorType: 'totp' })
      if (error || !en) return setMsg("We couldn't start set-up. Reload to try again.")
      setFactorId(en.id)
      setQr(en.totp.qr_code)
      setSecret(en.totp.secret)
      setState('enrol')
    })()
  }, [router])

  const verify = async (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    // Verified on the server, so the session cookie it sets lasts (Safari drops cookies set by scripts after 7 days).
    const r = await verifyAuthenticator(factorId, code)
    if (!r.ok) return setMsg(r.error)
    router.replace('/home')
  }

  return (
    <AuthFrame mood="coach" eyebrow="Keeping client records safe" title="Set up two-step sign-in">
      {state === 'enrol' ? (
        <div className="card">
          <p>Coach accounts protect client records, so they need an authenticator app such as Google Authenticator or 1Password. You only do this once: after today we only ask for its code if you reset your password.</p>
          {/* The QR code is an SVG data URL returned by Supabase. */}
          {qr ? <img src={qr} alt="QR code to add CoachMetric to your authenticator app" width={180} height={180} /> : null}
          <p className="small">Can't scan? Enter this key: <code>{secret}</code></p>
        </div>
      ) : null}
      {state !== 'loading' ? (
        <form className="card" onSubmit={verify} noValidate>
          <label htmlFor="totp">6-digit code from your app</label>
          <input id="totp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
          <p role="alert">{msg}</p>
          <button className="btn" type="submit">Verify</button>
        </form>
      ) : (
        <p role="status">{msg ?? 'Loading…'}</p>
      )}
    </AuthFrame>
  )
}
