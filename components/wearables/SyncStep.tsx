'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { syncNow } from '@/app/actions/wearables'

// Step 6: the first import (up to 30 days), then on to the confirmation.
export function SyncStep({ ws, connection, done }: { ws: string; connection: string; done: string }) {
  const router = useRouter()
  const [err, setErr] = useState<string | null>(null)
  const ran = useRef(false)
  useEffect(() => {
    if (ran.current) return
    ran.current = true
    void syncNow(ws, connection).then((r) => {
      if (r.ok) router.replace(`${done}&n=${r.result.written}`)
      else setErr(r.error)
    })
  }, [ws, connection, done, router])
  return err ? (
    <div role="alert">
      <p>{err}</p>
      <p className="small muted">Your device is connected. CoachMetric will keep trying in the background.</p>
      <a className="btn" href={`${done}&n=0`}>Continue</a>
    </div>
  ) : (
    <div className="wizdone" role="status" aria-live="polite">
      <span className="syncanim" aria-hidden="true" />
      <p><strong>Importing the last 30 days…</strong></p>
      <p className="small muted">This usually takes a few seconds.</p>
    </div>
  )
}
