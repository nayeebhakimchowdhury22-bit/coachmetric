'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setClientCheckinDay } from '@/app/actions/checkin-day'
import { DAY_NAMES, dayName } from '@/lib/app/checkin-day'
import { toast } from '@/lib/toast'

// "Allocated client check-in day": the dropdown on the invite form and on the client's Account tab.
export function CheckinDaySelect({ id, value, disabled, onChange }: { id: string; value: number; disabled?: boolean; onChange: (day: number) => void }) {
  return (
    <div className="ckday">
      <label htmlFor={id}>Allocated client check-in day</label>
      <select id={id} value={value} disabled={disabled} aria-describedby={`${id}-hint`} onChange={(e) => onChange(Number(e.target.value))}>
        {DAY_NAMES.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
      </select>
      <p className="small muted" id={`${id}-hint`}>{value === 7
        ? 'Due every Sunday, covering the week that ends that day.'
        : `Due every ${dayName(value)}, covering the Monday to Sunday before.`}</p>
    </div>
  )
}

const offline = { ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }

// Account tab: saves as soon as the day changes.
export function ClientCheckinDay({ ws, clientId, name, day }: { ws: string; clientId: string; name: string; day: number }) {
  const router = useRouter()
  const [v, setV] = useState(day)
  const [msg, setMsg] = useState('')
  const [pending, start] = useTransition()
  return (
    <div>
      <CheckinDaySelect id={`cd-${clientId}`} value={v} disabled={pending} onChange={(next) => {
        const prev = v
        setV(next); setMsg('')
        start(async () => {
          const r = await setClientCheckinDay(ws, clientId, next).catch(() => offline)
          if (!r.ok) { setV(prev); setMsg(r.error); return }
          toast(`${name} now checks in on ${dayName(next)}s`)
          router.refresh()
        })
      }} />
      {msg ? <p className="error" role="alert">{msg}</p> : null}
    </div>
  )
}
