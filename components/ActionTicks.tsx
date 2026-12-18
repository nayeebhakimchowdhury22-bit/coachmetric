'use client'
import { useState, useTransition } from 'react'
import { setActionDone } from '@/app/actions/client'

export type ClientAction = { id: string; body_snapshot: string; due_on: string; completed_at: string | null }

const due = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

// The client's actions from their coach, each with its due date and a tick.
export function ActionTicks({ ws, items, today, readOnly = false }: { ws: string; items: ClientAction[]; today: string; readOnly?: boolean }) {
  const [done, setDone] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((a) => [a.id, !!a.completed_at])))
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <>
      <ul className="actlist">
        {items.map((a) => {
          const on = done[a.id]
          const late = !on && a.due_on < today
          return (
            <li key={a.id} className={on ? 'done' : late ? 'late' : ''}>
              <label className="check" style={{ margin: 0 }}>
                <input type="checkbox" checked={on} disabled={readOnly || pending} onChange={() => {
                  const next = !on; setMsg(null); setDone((d) => ({ ...d, [a.id]: next }))
                  start(async () => {
                    try {
                      const r = await setActionDone(ws, a.id, next)
                      if (!r.ok) { setDone((d) => ({ ...d, [a.id]: on })); setMsg(r.error ?? null) }
                    } catch { setDone((d) => ({ ...d, [a.id]: on })); setMsg("We couldn't save that. Check your connection and try again.") }
                  })
                }} />
                <span>{a.body_snapshot}<br /><span className="small muted">{on ? 'Done' : late ? `Was due ${due(a.due_on)}` : `Due ${due(a.due_on)}`}</span></span>
              </label>
            </li>
          )
        })}
      </ul>
      <p role="alert" className="small">{msg}</p>
    </>
  )
}
