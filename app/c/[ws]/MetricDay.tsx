'use client'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveMetric } from '@/app/actions/client'
import { PROVIDER, isProvider } from '@/lib/wearables/catalogue'

// Each metric keeps one colour, matching the coach's coloured tiles (the word is always shown too).
const METRIC_TONE: Record<string, string> = { steps: 'core', sleep_hours: 'equip', energy: 'cat', hunger: 'chest', body_weight: 'used', weight: 'used' }

export type MetricRow = {
  key: string; label: string; unit: string; min: number; max: number; step: number
  value: number | null; version: number | null; target: number | null
  source?: string | null // the device it was confirmed from, when it came from one
}

type Pending = { value: number | null; version: number | null }
const storeKey = (ws: string, date: string) => `cm-pending:${ws}:${date}`

// Daily measurements for one date. Each field saves on its own when you leave it.
// If the phone is offline, the change waits on this device and is sent again when it is back
// online. Sending the same value twice is harmless: the database answers "unchanged".
export function MetricDay({ ws, date, rows, readOnly }: { ws: string; date: string; rows: MetricRow[]; readOnly: boolean }) {
  const [state, setState] = useState(() => Object.fromEntries(rows.map((r) => [r.key, { text: r.value === null ? '' : String(r.value), version: r.version, saved: r.value }])))
  const [status, setStatus] = useState<Record<string, string>>({})
  const router = useRouter()
  const [, startRefresh] = useTransition()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The rest of the page (day strip, week figures) catches up once the taps stop, in the background.
  const refreshSoon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => startRefresh(() => router.refresh()), 1200)
  }, [router])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const send = useCallback(async (key: string, value: number | null, version: number | null) => {
    setStatus((s) => ({ ...s, [key]: 'Saving…' }))
    try {
      const r = await saveMetric(ws, key, date, value, version)
      const pending = JSON.parse(localStorage.getItem(storeKey(ws, date)) || '{}') as Record<string, Pending>
      delete pending[key]
      localStorage.setItem(storeKey(ws, date), JSON.stringify(pending))
      if (r.ok) {
        setState((s) => ({ ...s, [key]: { text: value === null ? '' : String(value), version: r.version, saved: value } }))
        setStatus((s) => ({ ...s, [key]: r.outcome === 'cleared' ? 'Cleared' : 'Saved' }))
        if (r.outcome !== 'unchanged') refreshSoon()
      } else {
        if (r.latest) setState((s) => ({ ...s, [key]: { text: r.latest!.value === null ? '' : String(r.latest!.value), version: r.latest!.version, saved: r.latest!.value } }))
        setStatus((s) => ({ ...s, [key]: r.error }))
      }
    } catch {
      // Network failure: keep it on this device and try again later.
      const pending = JSON.parse(localStorage.getItem(storeKey(ws, date)) || '{}') as Record<string, Pending>
      pending[key] = { value, version }
      localStorage.setItem(storeKey(ws, date), JSON.stringify(pending))
      setStatus((s) => ({ ...s, [key]: 'Not sent yet. We will try again when you are back online.' }))
    }
  }, [ws, date, refreshSoon])

  const flush = useCallback(() => {
    const pending = JSON.parse(localStorage.getItem(storeKey(ws, date)) || '{}') as Record<string, Pending>
    for (const [k, p] of Object.entries(pending)) void send(k, p.value, p.version)
  }, [ws, date, send])

  useEffect(() => {
    flush()
    window.addEventListener('online', flush)
    return () => window.removeEventListener('online', flush)
  }, [flush])

  const commit = (r: MetricRow, text: string) => {
    const cur = state[r.key]
    const value = text.trim() === '' ? null : Number(text)
    if (value !== null && (!Number.isFinite(value) || value < r.min || value > r.max)) {
      setStatus((s) => ({ ...s, [r.key]: `Enter a number from ${r.min} to ${r.max}.` }))
      return
    }
    if (value === cur.saved) return
    void send(r.key, value, cur.version)
  }

  if (!rows.length) return <p className="empty">All measurements are switched off. You can turn them on in Settings.</p>

  const done = rows.filter((r) => state[r.key]?.saved !== null).length
  return (
    <div className="dci">
      <div className="dcihead" aria-live="polite">
        <span className="dcicount"><b>{done}</b> of {rows.length} logged</span>
        <span className="dcibar" aria-hidden="true"><i style={{ width: `${Math.round((done / rows.length) * 100)}%` }} /></span>
        {done === rows.length ? <span className="sbadge reviewed">Done</span> : null}
      </div>
      {rows.map((r) => {
        const s = state[r.key]
        const scale = r.min === 1 && r.max === 5
        const msg = status[r.key] ?? (s.saved === null ? 'Not recorded' : '')
        const bad = !!status[r.key] && !/^(Saving…|Saved|Cleared)$/.test(status[r.key]!)
        return (
          <div className={`dmetric tn-${METRIC_TONE[r.key] ?? 'full'}${s.saved !== null ? ' filled' : ''}`} key={r.key}>
            {scale ? (
              <fieldset className="scale5" disabled={readOnly}>
                <legend>{r.label}{r.source && isProvider(r.source) && s.saved === r.value ? <span className="srcbadge">From {PROVIDER[r.source].label}</span> : null}</legend>
                <div className="scalebtns">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n}>
                      <input type="radio" name={r.key} value={n} checked={s.text === String(n)}
                        onChange={() => { setState((st) => ({ ...st, [r.key]: { ...st[r.key], text: String(n) } })); commit(r, String(n)) }} />
                      <span>{n}</span>
                    </label>
                  ))}
                </div>
                <span className="scaleends small muted" aria-hidden="true"><span>Low</span><span>High</span></span>
              </fieldset>
            ) : (
              <div className="numrow">
                <label htmlFor={`m-${r.key}`}>
                  {r.label}
                  {r.source && isProvider(r.source) && s.saved === r.value ? <span className="srcbadge">From {PROVIDER[r.source].label}</span> : null}
                  {r.target !== null ? <span className="small muted mtarget">Target {r.target.toLocaleString('en-GB')}{r.unit ? ` ${r.unit}` : ''}</span> : null}
                </label>
                <span className="numfield">
                  <input id={`m-${r.key}`} inputMode="decimal" type="number" step={r.step} min={r.min} max={r.max} disabled={readOnly} placeholder="–"
                    enterKeyHint="next" value={s.text} onChange={(e) => setState((st) => ({ ...st, [r.key]: { ...st[r.key], text: e.target.value } }))}
                    onBlur={(e) => commit(r, e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
                  {r.unit ? <span className="numunit" aria-hidden="true">{r.unit}</span> : null}
                </span>
              </div>
            )}
            <div className={`status spread${bad ? ' bad' : ''}`} aria-live="polite">
              <span>{msg}</span>
              {s.saved !== null && !readOnly ? (
                <button type="button" className="link small" onClick={() => void send(r.key, null, s.version)} aria-label={`Clear ${r.label}`}>Clear</button>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}
