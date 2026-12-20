'use client'
import { useState, useTransition } from 'react'
import { startConnection } from '@/app/actions/wearables'

// Step 3: hands over to the provider's own sign-in page (the server action redirects there).
export function ConnectButton({ ws, provider, label }: { ws: string; provider: string; label: string }) {
  const [err, setErr] = useState<string | null>(null)
  const [busy, start] = useTransition()
  return (
    <div>
      <button type="button" className="btn" disabled={busy} aria-busy={busy}
        onClick={() => start(async () => { const r = await startConnection(ws, provider); if (r && !r.ok) setErr(r.error) })}>
        {busy ? 'Opening sign-in…' : label}
      </button>
      {err ? <p className="formerr" role="alert">{err}</p> : null}
    </div>
  )
}
