'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setClientReminders } from '@/app/actions/reminders'
import { toast } from '@/lib/toast'

export const DAILY_LABEL = 'Email a reminder each evening if they haven’t logged anything that day'
export const WEEKLY_LABEL = 'Email a reminder on their check-in day if the weekly check-in isn’t in'

// The two checkboxes, used on the invite form (controlled by the form) and the Account tab.
export function ReminderBoxes({ idp, daily, weekly, disabled, onChange }: {
  idp: string; daily: boolean; weekly: boolean; disabled?: boolean; onChange: (v: { daily: boolean; weekly: boolean }) => void
}) {
  return (
    <fieldset className="reminderset">
      <legend>Reminder emails</legend>
      <label className="check"><input id={`${idp}-daily`} type="checkbox" role="switch" checked={daily} disabled={disabled} onChange={(e) => onChange({ daily: e.target.checked, weekly })} /> {DAILY_LABEL}</label>
      <label className="check"><input id={`${idp}-weekly`} type="checkbox" role="switch" checked={weekly} disabled={disabled} onChange={(e) => onChange({ daily, weekly: e.target.checked })} /> {WEEKLY_LABEL}</label>
      <p className="small muted">Only sent if they haven’t done it yet, in their own time zone. The email just says a check-in is open; no details.</p>
    </fieldset>
  )
}

const offline = { ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }

// Account tab: saves as soon as a box changes.
export function ClientReminders({ ws, clientId, name, daily, weekly, optedOut, archived }: {
  ws: string; clientId: string; name: string; daily: boolean; weekly: boolean; optedOut: boolean; archived: boolean
}) {
  const router = useRouter()
  const [v, setV] = useState({ daily, weekly })
  const [msg, setMsg] = useState('')
  const [pending, start] = useTransition()
  return (
    <div>
      <ReminderBoxes idp={`rm-${clientId}`} daily={v.daily} weekly={v.weekly} disabled={pending} onChange={(next) => {
        const prev = v
        setV(next); setMsg('')
        start(async () => {
          const r = await setClientReminders(ws, clientId, next.daily, next.weekly).catch(() => offline)
          if (!r.ok) { setV(prev); setMsg(r.error); return }
          toast(`Reminders saved for ${name}`)
          router.refresh()
        })
      }} />
      {optedOut ? <p className="small warn" role="note">{name} has switched reminder emails off in their own settings, so none will be sent until they turn them back on.</p> : null}
      {archived ? <p className="small muted">Paused clients get no reminders.</p> : null}
      {msg ? <p className="error" role="alert">{msg}</p> : null}
    </div>
  )
}
