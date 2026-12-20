'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveWearablePrefs } from '@/app/actions/wearables'
import { METRIC, PROVIDER, type MetricKey, type ProviderKey } from '@/lib/wearables/catalogue'

type Row = { metric: MetricKey; import: boolean; share: boolean; preferred: ProviderKey | null; sources: ProviderKey[] }

// Manage permissions: per measurement, import on/off, coach can see on/off, and the preferred device when
// more than one supplies it. Saved straight away; a change in sharing applies to the coach's next page view.
export function PrefsForm({ ws, rows }: { ws: string; rows: Row[] }) {
  const [state, setState] = useState(rows)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const router = useRouter()
  const save = (next: Row[], changed: Row) => {
    setState(next)
    start(async () => {
      const r = await saveWearablePrefs(ws, [{ metric: changed.metric, import: changed.import, share: changed.share, preferred: changed.preferred }])
      setMsg(r.ok ? `Saved: ${METRIC[changed.metric].label}.` : r.error)
      router.refresh()
    })
  }
  const upd = (i: number, patch: Partial<Row>) => {
    const row = { ...state[i]!, ...patch }
    if (!row.import) row.share = false
    save(state.map((r, j) => (j === i ? row : r)), row)
  }
  return (
    <div className="wscroll">
      <table className="wtable">
        <thead><tr><th>Measurement</th><th>Import</th><th>Coach can see</th><th>Preferred source</th></tr></thead>
        <tbody>
          {state.map((r, i) => (
            <tr key={r.metric}>
              <td>{METRIC[r.metric].label}</td>
              <td><input type="checkbox" aria-label={`Import ${METRIC[r.metric].label}`} checked={r.import} disabled={busy} onChange={(e) => upd(i, { import: e.target.checked })} style={{ width: 20, height: 20, minHeight: 0 }} /></td>
              <td><input type="checkbox" aria-label={`Coach can see ${METRIC[r.metric].label}`} checked={r.share} disabled={busy || !r.import} onChange={(e) => upd(i, { share: e.target.checked })} style={{ width: 20, height: 20, minHeight: 0 }} /></td>
              <td>{r.sources.length > 1 ? (
                <select aria-label={`Preferred source for ${METRIC[r.metric].label}`} value={r.preferred ?? ''} disabled={busy} onChange={(e) => upd(i, { preferred: (e.target.value || null) as ProviderKey | null })} style={{ minHeight: 34, padding: '4px 8px', width: 'auto' }}>
                  <option value="">Automatic</option>
                  {r.sources.map((p) => <option key={p} value={p}>{PROVIDER[p].label}</option>)}
                </select>) : <span className="small muted">{r.sources[0] ? PROVIDER[r.sources[0]].label : '–'}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted" role="status" aria-live="polite">{msg ?? 'Changes save straight away.'}</p>
    </div>
  )
}
