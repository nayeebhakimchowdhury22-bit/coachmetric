'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setAlertState, saveAlertRule } from '@/app/actions/wearables'

const plus = (today: string, n: number) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

export function AlertActions({ ws, client, fingerprint, rule, today }: { ws: string; client: string; fingerprint: string; rule: string; today: string }) {
  const [err, setErr] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const router = useRouter()
  const act = (action: 'reviewed' | 'snooze', until: string | null) => start(async () => {
    const r = await setAlertState(ws, client, fingerprint, rule, action, until)
    if (!r.ok) setErr(r.error); else router.refresh()
  })
  return (
    <>
      <button type="button" className="btn secondary" disabled={busy} onClick={() => act('reviewed', null)}>Mark reviewed</button>
      <button type="button" className="btn secondary" disabled={busy} onClick={() => act('snooze', plus(today, 3))}>Snooze 3 days</button>
      {err ? <span className="formerr" role="alert">{err}</span> : null}
    </>
  )
}

export function RuleRow({ ws, rule, label, thresholdLabel, unit, daysLabel, setting }: {
  ws: string; rule: string; label: string; thresholdLabel: string; unit: string; daysLabel: string; setting: { enabled: boolean; threshold: number; days: number }
}) {
  const [s, setS] = useState(setting)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const save = (n: typeof s) => { setS(n); start(async () => { const r = await saveAlertRule(ws, rule, n.enabled, n.threshold, n.days); setMsg(r.ok ? 'Saved' : r.error) }) }
  return (
    <tr>
      <td><label className="check" style={{ margin: 0 }}><input type="checkbox" checked={s.enabled} disabled={busy} onChange={(e) => save({ ...s, enabled: e.target.checked })} /> <span>{label}</span></label></td>
      <td><label className="small muted">{thresholdLabel}<br /><input type="number" min={1} max={1000} step={1} value={s.threshold} disabled={busy || !s.enabled} style={{ width: 90, minHeight: 34, padding: '4px 8px' }}
        onChange={(e) => setS({ ...s, threshold: Number(e.target.value) })} onBlur={() => save(s)} /> {unit}</label></td>
      <td>{daysLabel ? <label className="small muted">{daysLabel}<br /><input type="number" min={3} max={28} value={s.days} disabled={busy || !s.enabled} style={{ width: 80, minHeight: 34, padding: '4px 8px' }}
        onChange={(e) => setS({ ...s, days: Number(e.target.value) })} onBlur={() => save(s)} /> days</label> : null}</td>
      <td className="small muted" role="status">{msg}</td>
    </tr>
  )
}
