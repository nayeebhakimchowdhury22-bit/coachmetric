'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { syncNow } from '@/app/actions/wearables'
import { Icon } from '@/components/Icon'

export function SyncButton({ ws, connection, label = 'Sync now' }: { ws: string; connection: string; label?: string }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const router = useRouter()
  return (
    <>
      <button type="button" className="btn secondary" disabled={busy} aria-busy={busy}
        onClick={() => start(async () => {
          setMsg(null)
          const r = await syncNow(ws, connection)
          setMsg(r.ok ? (r.result.written ? `Updated ${r.result.written} readings.` : 'Already up to date.') : r.error)
          router.refresh()
        })}>
        <Icon name="refresh" size={15} /> {busy ? 'Synchronising…' : label}
      </button>
      {msg ? <span className="small muted" role="status" style={{ flexBasis: '100%' }}>{msg}</span> : null}
    </>
  )
}
