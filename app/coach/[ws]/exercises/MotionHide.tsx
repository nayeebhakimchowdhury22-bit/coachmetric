'use client'
import { useState, useTransition } from 'react'
import { setMotionHidden } from '@/app/actions/motion'

// Hides (or shows again) the library animation for this workspace's clients. The coach can still preview it.
export function MotionHide({ ws, catalogueId, hidden }: { ws: string; catalogueId: string; hidden: boolean }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <div className="row tight">
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => start(async () => {
        const r = await setMotionHidden(ws, catalogueId, !hidden)
        setMsg(r.ok ? null : r.error)
      })}>{hidden ? 'Show to my clients' : 'Hide from my clients'}</button>
      <span role="status" className="small">{msg}</span>
    </div>
  )
}
