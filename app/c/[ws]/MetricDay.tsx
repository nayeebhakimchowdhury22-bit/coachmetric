'use client'
import { useCallback, useEffect, useState } from 'react'
import { saveMetric } from '@/app/actions/client'

export type MetricRow = {
  key: string; label: string; unit: string; min: number; max: number; step: number
  value: number | null; version: number | null; target: number | null
}

type Pending = { value: number | null; version: number | null }
const storeKey = (ws: string, date: string) => `cm-pending:${ws}:${date}`

// Daily measurements for one date. Each field saves on its own when you leave it.
// If the phone is offline, the change waits on this device and is sent again when it is back
// online. Sending the same value twice is harmless: the database answers "unchanged".
export function MetricDay({ ws, date, rows, readOnly }: { ws: string; date: string; rows: MetricRow[]; readOnly: boolean }) {
  const [state, setState] = useState(() => Object.fromEntries(rows.map((r) => [r.key, { text: r.value === null ? '' : String(r.value), version: r.version, saved: r.value }])))
  const [status, setStatus] = useState<Record<string, string>>({})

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
  }, [ws, date])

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

  return (
    <div className="card">
      {rows.map((r) => {
        const s = state[r.key]
        const scale = r.min === 1 && r.max === 5
        return (
          <div className="metric" key={r.key}>
            {scale ? (
              <fieldset className="choices" style={{ gridColumn: '1 / -1', margin: 0 }} disabled={readOnly}>
                <legend>{r.label} <span className="small muted">(1 low, 5 high)</span></legend>
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n}>
                    <input type="radio" name={r.key} value={n} checked={s.text === String(n)}
                      onChange={() => { setState((st) => ({ ...st, [r.key]: { ...st[r.key], text: String(n) } })); commit(r, String(n)) }} />
                    <span>{n}</span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <>
                <label htmlFor={`m-${r.key}`} style={{ margin: 0 }}>
                  {r.label} <span className="small muted">{r.unit}</span>
                  {r.target !== null ? <span className="small muted" style={{ display: 'block', fontWeight: 400 }}>Target {r.target.toLocaleString('en-GB')}</span> : null}
                </label>
                <input id={`m-${r.key}`} inputMode="decimal" type="number" step={r.step} min={r.min} max={r.max} disabled={readOnly}
                  value={s.text} onChange={(e) => setState((st) => ({ ...st, [r.key]: { ...st[r.key], text: e.target.value } }))}
                  onBlur={(e) => commit(r, e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
              </>
            )}
            <div className="status spread" aria-live="polite">
              <span>{status[r.key] ?? (s.saved === null ? 'Not recorded' : '')}</span>
              {s.saved !== null && !readOnly ? (
                <button type="button" className="link small" onClick={() => void send(r.key, null, s.version)}>Clear</button>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}
