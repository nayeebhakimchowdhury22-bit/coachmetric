'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { duplicateProgramme } from '@/app/actions/coaching'

// Copies the programme's newest version into a new draft and opens it for editing.
export function DuplicateButton({ ws, programmeId, name, compact = false }: { ws: string; programmeId: string; name: string; compact?: boolean }) {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const go = () => {
    setMsg(null)
    start(async () => {
      try {
        const r = await duplicateProgramme(ws, programmeId)
        if (!r.ok) return setMsg(r.error)
        router.push(`/coach/${ws}/programmes/${r.programmeId}`)
      } catch { setMsg("We couldn't copy it. Check your connection and try again.") }
    })
  }
  return (
    <span className="dupbtn">
      <button type="button" className={compact ? 'link small' : 'btn small secondary'} disabled={pending} onClick={go} aria-label={`Duplicate ${name}`}>
        {pending ? 'Copying…' : 'Duplicate'}
      </button>
      {msg ? <span role="alert" className="small">{msg}</span> : null}
    </span>
  )
}
