'use client'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveMetric } from '@/app/actions/client'
import { useDayCounts } from '@/components/client/DayCounts'

export type MetricRow = {
  key: string; label: string; unit: string; min: number; max: number; step: number
  value: number | null; version: number | null; target: number | null
  source?: string | null // the device it was confirmed from, when it came from one
}
type Entry = { text: string; version: number | null; saved: number | null; source: string | null }
type Pending = { value: number | null; version: number | null }
export type SendResult = { ok: true } | { ok: false; error: string; waiting?: boolean; latest?: number | null }

const storeKey = (ws: string, date: string) => `cm-pending:${ws}:${date}`
const readPending = (ws: string, date: string) => { try { return JSON.parse(localStorage.getItem(storeKey(ws, date)) || '{}') as Record<string, Pending> } catch { return {} } }
const entryOf = (r: MetricRow): Entry => ({ text: r.value === null ? '' : String(r.value), version: r.version, saved: r.value, source: r.source ?? null })

// The one place daily measurements are saved from, whatever the screen: the tablet and desktop form saves a field
// when you leave it, the phone's editors when you press Save. If the phone is offline, the change waits on this
// device and is sent again when it is back online. Sending the same value twice is harmless: the database answers
// "unchanged".
// `also` is what else counts as logged that day (the question about the coach's meals).
export function useMetricLog(ws: string, date: string, rows: MetricRow[], also = 0) {
  const [state, setState] = useState<Record<string, Entry>>(() => Object.fromEntries(rows.map((r) => [r.key, entryOf(r)])))
  const [status, setStatus] = useState<Record<string, string>>({})
  const [waiting, setWaiting] = useState<Record<string, number | null>>({})
  const router = useRouter()
  const [, startRefresh] = useTransition()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const touched = useRef<Record<string, number>>({})
  const { report } = useDayCounts()
  // The rest of the page (week figures, coach lists) catches up once the taps stop, in the background.
  const refreshSoon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => startRefresh(() => router.refresh()), 1200)
  }, [router])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  // Newer values from the server (a confirmed device reading, another tab) are taken in place, so an open editor
  // and the focus stay put. A field saved here a moment ago, or with unsaved typing in it, is left alone.
  useEffect(() => {
    setState((s) => {
      let next = s
      for (const r of rows) {
        const e = s[r.key]
        if (e && e.version === r.version && e.saved === r.value && e.source === (r.source ?? null)) continue
        const newer = !!e && e.version !== null && r.version !== null ? Math.sign(r.version - e.version) : 0
        if (e && (newer < 0 || (newer === 0 && Date.now() - (touched.current[r.key] ?? 0) < 4000))) continue
        if (e && e.text !== (e.saved === null ? '' : String(e.saved))) continue
        next = { ...next, [r.key]: entryOf(r) }
      }
      return next
    })
  }, [rows])

  const logged = rows.filter((r) => (state[r.key]?.saved ?? null) !== null).length
  useEffect(() => { report(date, logged + also) }, [report, date, logged, also])

  const send = useCallback(async (key: string, value: number | null, version: number | null): Promise<SendResult> => {
    setStatus((s) => ({ ...s, [key]: 'Saving…' }))
    touched.current[key] = Date.now()
    const settle = () => setWaiting((w) => { if (!(key in w)) return w; const n = { ...w }; delete n[key]; return n })
    try {
      const r = await saveMetric(ws, key, date, value, version)
      touched.current[key] = Date.now()
      const pending = readPending(ws, date)
      delete pending[key]
      localStorage.setItem(storeKey(ws, date), JSON.stringify(pending))
      settle()
      if (r.ok) {
        // Correcting a device's reading by hand makes it the client's own entry.
        setState((s) => ({ ...s, [key]: { text: value === null ? '' : String(value), version: r.version, saved: value, source: r.outcome === 'unchanged' ? s[key]?.source ?? null : null } }))
        setStatus((s) => ({ ...s, [key]: r.outcome === 'cleared' ? 'Cleared' : 'Saved' }))
        if (r.outcome !== 'unchanged') refreshSoon()
        return { ok: true }
      }
      if (r.latest) setState((s) => ({ ...s, [key]: { ...s[key]!, text: r.latest!.value === null ? '' : String(r.latest!.value), version: r.latest!.version, saved: r.latest!.value } }))
      setStatus((s) => ({ ...s, [key]: r.error }))
      return { ok: false, error: r.error, ...(r.latest ? { latest: r.latest.value } : {}) }
    } catch {
      // Network failure: keep it on this device and try again later.
      const pending = readPending(ws, date)
      pending[key] = { value, version }
      localStorage.setItem(storeKey(ws, date), JSON.stringify(pending))
      setWaiting((w) => ({ ...w, [key]: value }))
      const error = 'Not sent yet. We will try again when you are back online.'
      setStatus((s) => ({ ...s, [key]: error }))
      return { ok: false, error, waiting: true }
    }
  }, [ws, date, refreshSoon])

  const flush = useCallback(() => {
    for (const [k, p] of Object.entries(readPending(ws, date))) void send(k, p.value, p.version)
  }, [ws, date, send])
  useEffect(() => {
    flush()
    window.addEventListener('online', flush)
    return () => window.removeEventListener('online', flush)
  }, [flush])

  // A device reading the client has just confirmed: shown at once, its version follows from the server.
  const adopt = useCallback((key: string, value: number, source: string | null) => {
    delete touched.current[key]
    setState((s) => ({ ...s, [key]: { text: String(value), version: s[key]?.version ?? null, saved: value, source } }))
  }, [])

  return { state, setState, status, setStatus, waiting, send, adopt, logged }
}
export type MetricLog = ReturnType<typeof useMetricLog>
