'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setMessaging } from '@/app/actions/messages'
import { toast } from '@/lib/toast'

const offline = { ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }

// Turns messages on (or off) for many clients at once, 500 per request.
async function setAll(ws: string, ids: string[], on: boolean) {
  let changed = 0
  for (let i = 0; i < ids.length; i += 500) {
    const r = await setMessaging(ws, ids.slice(i, i + 500), on).catch(() => offline)
    if (!r.ok) return r
    changed += r.changed
  }
  return { ok: true as const, changed }
}

// Messages page: turn on for every active client, or for one client and open their conversation.
export function MessagingBulk({ ws, activeIds, off }: { ws: string; activeIds: string[]; off: { id: string; name: string }[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [pick, setPick] = useState('')
  const [msg, setMsg] = useState('')
  const [confirmOff, setConfirmOff] = useState(false)
  const run = (ids: string[], on: boolean, then?: string) => start(async () => {
    setMsg('')
    const r = await setAll(ws, ids, on)
    if (!r.ok) { setMsg(r.error); return }
    setConfirmOff(false)
    toast(on ? (then ? 'Messages turned on' : `Messages turned on for ${r.changed} ${r.changed === 1 ? 'client' : 'clients'}`) : `Messages turned off for ${r.changed} ${r.changed === 1 ? 'client' : 'clients'}`)
    if (then) router.push(then); else router.refresh()
  })
  const onCount = activeIds.length - off.length
  return (
    <div className="msgbulk">
      <p className="small muted" style={{ margin: 0 }}>Messages are on for <strong>{onCount}</strong> of {activeIds.length} active {activeIds.length === 1 ? 'client' : 'clients'}. New clients can message you as soon as they join. You can turn messages off for anyone, here or on their profile.</p>
      {off.length ? (
        <form className="msgstart" onSubmit={(e) => { e.preventDefault(); if (pick) run([pick], true, `/coach/${ws}/messages/${pick}`) }}>
          <label htmlFor="cm-start" className="sr">Client</label>
          <select id="cm-start" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose a client…</option>
            {off.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="btn small" type="submit" disabled={pending || !pick}>Turn on and open</button>
        </form>
      ) : null}
      <div className="row">
        {off.length ? <button type="button" className="btn small secondary" disabled={pending} onClick={() => run(off.map((c) => c.id), true)}>Turn on for all {off.length} remaining</button> : null}
        {onCount ? (confirmOff
          ? <button type="button" className="btn small danger" disabled={pending} onClick={() => run(activeIds, false)}>Tap again to turn off for all {onCount}</button>
          : <button type="button" className="btn small secondary" disabled={pending} onClick={() => setConfirmOff(true)}>Turn off for everyone</button>) : null}
      </div>
      <p role="status" aria-live="polite" className={msg ? 'error' : 'sr'}>{msg || (pending ? 'Saving…' : '')}</p>
    </div>
  )
}

// One client's switch, on their profile and in their conversation.
export function MessagingSwitch({ ws, clientId, name, on, archived }: { ws: string; clientId: string; name: string; on: boolean; archived: boolean }) {
  const router = useRouter()
  const [v, setV] = useState(on)
  const [msg, setMsg] = useState('')
  const [pending, start] = useTransition()
  return (
    <div className="msgswitch">
      <label className="check">
        <input type="checkbox" role="switch" checked={v} disabled={pending || (archived && !v)} aria-describedby={`ms-${clientId}`} onChange={(e) => {
          const next = e.target.checked
          setV(next); setMsg('')
          start(async () => {
            const r = await setMessaging(ws, [clientId], next).catch(() => offline)
            if (!r.ok) { setV(!next); setMsg(r.error); return }
            toast(next ? `Messages on for ${name}` : `Messages off for ${name}`)
            router.refresh()
          })
        }} /> Messages with {name}
      </label>
      <p id={`ms-${clientId}`} className={msg ? 'error' : 'small muted'}>{msg || (archived ? 'Paused clients can’t message. Earlier messages stay readable.' : v ? 'On: either of you can write. Turning it off keeps what was written.' : 'Off: they can’t write to you.')}</p>
    </div>
  )
}
