'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { confirmImported } from '@/app/actions/wearables'
import { PROVIDER } from '@/lib/wearables/catalogue'
import type { Autofill as Data } from '@/lib/wearables/autofill'
import { ProviderMark } from './ProviderMark'

const fmt = (v: number, dp: number) => v.toLocaleString('en-GB', { maximumFractionDigits: dp, minimumFractionDigits: dp })
const ago = (iso: string | null) => {
  if (!iso) return 'not yet'
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}

// Above the daily check-in: what the devices recorded for this day, ready to review and confirm.
export function Autofill({ ws, date, data, stepTarget, readOnly, devicesHref }: { ws: string; date: string; data: Data; stepTarget: number | null; readOnly: boolean; devicesHref: string }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const router = useRouter()
  const auto = data.items.filter((i) => i.state === 'confirmed' || i.state === 'ready' || i.state === 'differs').length
  const ready = data.items.filter((i) => i.state === 'ready')
  const filled = data.items.filter((i) => i.state === 'confirmed').length
  const manualLeft = Math.max(0, data.total - auto)
  const steps = data.items.find((i) => i.checkin === 'steps')
  const confirm = (items: { observation: string; replace?: boolean }[]) => start(async () => {
    const r = await confirmImported(ws, date, items)
    setMsg(r.ok ? (Object.values(r.outcomes).includes('saved') ? 'Added to your check-in.' : 'Nothing changed.') : r.error)
    router.refresh()
  })
  return (
    <section className="autofill" aria-labelledby="af-h">
      <div className="afhead">
        <h3 id="af-h">{auto} of your {data.total} daily measurements {auto === 1 ? 'is' : 'are'} ready from your devices{data.demo ? <> <span className="demotag">Demo</span></> : null}</h3>
        <span className="small muted" suppressHydrationWarning>Last synced {ago(data.lastSync)}</span>
      </div>
      <p className="small muted" style={{ margin: '4px 0 0' }}>{manualLeft ? `${manualLeft} left to enter yourself.` : 'Nothing left to enter by hand.'} Check the values, then add them. Nothing is sent to your coach until you do.</p>
      <div className="afrows">
        {data.items.map((i) => (
          <div className="afrow" key={i.checkin}>
            {i.provider ? <ProviderMark provider={i.provider} size="sm" /> : <span />}
            <span>
              {i.label}{' '}
              {i.state === 'missing' ? <span className="muted">· not received yet</span>
                : i.state === 'confirmed' ? <span className="muted">· in your check-in{i.provider ? ` · synced from ${PROVIDER[i.provider].label}` : ''}</span>
                : i.state === 'differs' ? <span className="muted">· you entered {fmt(i.entered!, i.dp)} {i.unit}</span>
                : <span className="muted">· from {PROVIDER[i.provider!].label}, not added yet</span>}
              {i.checkin === 'steps' && stepTarget && i.device !== null ? <span className="afbar" aria-label={`${Math.round((i.device / stepTarget) * 100)}% of your ${stepTarget.toLocaleString('en-GB')} step target`}><i style={{ width: `${Math.min(100, Math.round((i.device / stepTarget) * 100))}%` }} /></span> : null}
            </span>
            <span>
              {i.device !== null ? <b>{fmt(i.device, i.dp)} <span className="muted">{i.unit}</span></b> : <span className="muted">–</span>}
              {i.state === 'differs' && !readOnly && i.observation ? <> <button type="button" className="link small" disabled={busy} onClick={() => confirm([{ observation: i.observation!, replace: true }])}>Use device value</button></> : null}
            </span>
          </div>
        ))}
      </div>
      <div className="spread">
        {ready.length && !readOnly ? (
          <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={() => confirm(ready.map((i) => ({ observation: i.observation! })))}>
            {busy ? 'Adding…' : `Add ${ready.length} to my check-in`}
          </button>
        ) : <span className="small muted">{filled ? 'Device values are in your check-in. You can still correct any of them below.' : ''}</span>}
        <Link className="link small" href={devicesHref}>Devices</Link>
      </div>
      {msg ? <p className="small" role="status">{msg}</p> : null}
    </section>
  )
}
