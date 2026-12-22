'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { copyTemplate } from '@/app/actions/templates'

// Copies a template into the coach's programmes as a draft and opens it in the builder.
export function CopyTemplateButton({ ws, slug, name, compact = false }: { ws: string; slug: string; name: string; compact?: boolean }) {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const go = () => {
    setMsg(null)
    start(async () => {
      try {
        const r = await copyTemplate(ws, slug)
        if (!r.ok) return setMsg(r.error)
        router.push(`/coach/${ws}/programmes/${r.programmeId}`)
      } catch { setMsg("We couldn't copy it. Check your connection and try again.") }
    })
  }
  return (
    <span className="dupbtn">
      <button type="button" className={compact ? 'btn small secondary' : 'btn secondary'} disabled={pending} onClick={go} aria-label={`Customise a copy of ${name}`}>
        {pending ? 'Copying…' : compact ? 'Customise' : 'Customise a copy'}
      </button>
      {msg ? <span role="alert" className="small">{msg}</span> : null}
    </span>
  )
}
