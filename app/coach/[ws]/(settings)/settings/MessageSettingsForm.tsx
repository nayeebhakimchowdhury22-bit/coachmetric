'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveMessageSettings } from '@/app/actions/messages'
import { replyText } from '@/lib/app/messages'

const REPLY = [1, 2, 4, 8, 12, 24, 48, 72]

// What clients see at the top of their conversation: when the coach reads messages, and how soon they reply.
export function MessageSettingsForm({ ws, hours, reply }: { ws: string; hours: string; reply: number | null }) {
  const router = useRouter()
  const [h, setH] = useState(hours)
  const [r, setR] = useState(reply ? String(reply) : '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const options = reply && !REPLY.includes(reply) ? [...REPLY, reply].sort((a, b) => a - b) : REPLY
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      setMsg(null)
      start(async () => {
        const res = await saveMessageSettings(ws, h, r ? Number(r) : null).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }))
        if (res.ok) { setMsg({ ok: true, text: 'Message settings saved.' }); router.refresh() }
        else setMsg({ ok: false, text: res.error })
      })
    }}>
      <label htmlFor="msg-hours">When you read messages</label>
      <input id="msg-hours" maxLength={120} value={h} onChange={(e) => setH(e.target.value)} placeholder="Weekdays 9am to 5pm" aria-describedby="msg-hours-hint" />
      <p id="msg-hours-hint" className="small muted">Shown at the top of each client&apos;s conversation. Leave empty to show nothing.</p>
      <label htmlFor="msg-reply">Usual reply time</label>
      <select id="msg-reply" value={r} onChange={(e) => setR(e.target.value)}>
        <option value="">Don&apos;t show</option>
        {options.map((n) => <option key={n} value={n}>{replyText(n)!.replace('Usually replies ', '')}</option>)}
      </select>
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save message settings'}</button>
      <p role="status" aria-live="polite" className={msg && !msg.ok ? 'error' : 'small muted'}>{msg?.text ?? ''}</p>
    </form>
  )
}
