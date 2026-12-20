'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveConnectionChoices } from '@/app/actions/wearables'
import { CATEGORY_LABEL, METRIC, type Category, type MetricKey } from '@/lib/wearables/catalogue'

const HINT: Partial<Record<MetricKey, string>> = {
  recovery_score: 'The provider’s own score. Shown as theirs, never mixed with other devices.',
  readiness_score: 'The provider’s own score. Shown as theirs, never mixed with other devices.',
  hrv_rmssd: 'Compared only with readings from the same device.', hrv_sdnn: 'Compared only with readings from the same device.',
  weight: 'Only filled into your check-in if you track weight.', training_strain: 'The provider’s own score.', day_strain: 'The provider’s own score.',
}

// Step 4 (what to import) and step 5 (what your coach can see, from what you import).
export function ChoicesForm({ ws, provider, step, metrics, initial, imported, next, back }: {
  ws: string; provider: string; step: 4 | 5; metrics: MetricKey[]; initial: MetricKey[]; imported: MetricKey[]; next: string; back: string
}) {
  const [on, setOn] = useState(new Set(initial))
  const [err, setErr] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const router = useRouter()
  const list = step === 4 ? metrics : imported
  const groups = (Object.keys(CATEGORY_LABEL) as Category[]).map((c) => ({ c, items: list.filter((m) => METRIC[m].category === c) })).filter((g) => g.items.length)
  const all = on.size === list.length
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      start(async () => {
        const r = step === 4 ? await saveConnectionChoices(ws, provider, [...on], null) : await saveConnectionChoices(ws, provider, imported, [...on])
        if (!r.ok) setErr(r.error); else router.push(next)
      })
    }}>
      <div className="spread" style={{ marginBottom: 8 }}>
        <span className="small muted">{on.size} of {list.length} chosen</span>
        <button type="button" className="link small" onClick={() => setOn(all ? new Set() : new Set(list))}>{all ? 'Clear all' : 'Choose all'}</button>
      </div>
      {groups.map((g) => (
        <fieldset key={g.c} className="metricgroup">
          <legend>{CATEGORY_LABEL[g.c]}</legend>
          {g.items.map((m) => (
            <label key={m} className="mcheck">
              <input type="checkbox" name="metric" value={m} checked={on.has(m)} onChange={(e) => { const s = new Set(on); if (e.target.checked) s.add(m); else s.delete(m); setOn(s) }} />
              <span>{METRIC[m].label}{HINT[m] ? <small>{HINT[m]}</small> : null}</span>
            </label>
          ))}
        </fieldset>
      ))}
      {step === 5 && !on.size ? <p className="small muted">Nothing shared: your coach won’t see any device data, only what you enter in check-ins.</p> : null}
      {err ? <p className="formerr" role="alert">{err}</p> : null}
      <div className="wizfoot">
        <a className="btn secondary" href={back}>Back</a>
        <button className="btn" disabled={busy || (step === 4 && !on.size)} aria-busy={busy}>{busy ? 'Saving…' : step === 4 ? 'Continue' : on.size ? `Share ${on.size} with my coach` : 'Continue without sharing'}</button>
      </div>
    </form>
  )
}
