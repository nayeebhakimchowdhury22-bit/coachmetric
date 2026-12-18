'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { sendFeedback } from '@/app/actions/coaching'

const GROUPS: Record<string, string> = { encourage: 'Encourage', adjust: 'Adjust', support: 'Support' }

export function FeedbackPicker({ ws, checkinId, templates }: { ws: string; checkinId: string; templates: { id: string; grp: string; body: string }[] }) {
  const router = useRouter()
  const [picked, setPicked] = useState<string[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? p : [...p, id]))
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      if (!picked.length) return setMsg('Choose at least one message.')
      start(async () => {
        try {
          const r = await sendFeedback(ws, checkinId, picked)
          if (!r.ok) return setMsg(r.error)
          router.push(`/coach/${ws}`)
        } catch { setMsg("We couldn't send it. Check your connection and try again.") }
      })
    }}>
      <h2 style={{ marginTop: 0 }}>Choose up to 3 messages</h2>
      {Object.entries(GROUPS).map(([g, name]) => (
        <fieldset key={g} style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
          <legend style={{ fontWeight: 600 }}>{name}</legend>
          {templates.filter((t) => t.grp === g).map((t) => (
            <label className="check" key={t.id}>
              <input type="checkbox" checked={picked.includes(t.id)} disabled={!picked.includes(t.id) && picked.length >= 3} onChange={() => toggle(t.id)} />
              <span>{t.body}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <p className="small muted">{picked.length} of 3 chosen. Messages are sent in the order you pick them.</p>
      <p role="alert">{msg}</p>
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send feedback'}</button>
    </form>
  )
}
