'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { setTarget } from '@/app/actions/coaching'
import { Icon } from '../Icon'

type State = 'idle' | 'editing' | 'saving' | 'saved' | 'failed'

// A daily target edited in place: press Edit, type, Enter or Save. Shows saving, saved and failed, and
// keeps what was typed after a failure so nothing is lost. Escape puts the old value back.
export function InlineTarget({ ws, clientId, metric, label, value, today, unit, step, min, max }: {
  ws: string; clientId: string; metric: 'steps' | 'sleep_hours'; label: string; value: number | null; today: string
  unit: string; step: number; min: number; max: number
}) {
  const router = useRouter()
  const [state, setState] = useState<State>('idle')
  const [text, setText] = useState(value === null ? '' : String(value))
  const [shown, setShown] = useState(value)
  const [err, setErr] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const id = `it-${metric}`
  const fmt = (n: number | null) => n === null ? 'Not set' : `${n.toLocaleString('en-GB')} ${unit}`

  async function save() {
    const t = text.trim()
    const n = t === '' ? null : Number(t)
    if (n !== null && (!Number.isFinite(n) || n < min || n > max)) { setErr(`Use a number from ${min.toLocaleString('en-GB')} to ${max.toLocaleString('en-GB')}, or leave it empty.`); setState('failed'); return }
    if (n === shown) { setState('idle'); return }
    setState('saving'); setErr('')
    try {
      const r = await setTarget(ws, clientId, metric, n, today)
      if (!r.ok) { setErr(r.error); setState('failed'); return }
      setShown(n); setState('saved'); router.refresh()
    } catch { setErr("Couldn't save. Check your connection and try again."); setState('failed') }
  }

  const editing = state === 'editing' || state === 'saving' || state === 'failed'
  return (
    <div className="pvfact inline">
      <dt><label htmlFor={editing ? id : undefined}>{label}</label></dt>
      <dd>
        {editing ? (
          <form className="inlinefield" onSubmit={(e) => { e.preventDefault(); void save() }}>
            <input id={id} ref={input} inputMode="decimal" value={text} disabled={state === 'saving'} aria-invalid={state === 'failed'} aria-describedby={`${id}-msg`}
              onChange={(e) => { setText(e.target.value.replace(/[^\d.]/g, '')); if (state === 'failed') setState('editing') }}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setText(shown === null ? '' : String(shown)); setErr(''); setState('idle') } }}
              autoFocus placeholder="Not set" step={step} />
            <span className="small muted">{unit}</span>
            <button className="btn small" type="submit" disabled={state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save'}</button>
          </form>
        ) : (
          <span className="inlineval">
            <strong>{fmt(shown)}</strong>
            <button type="button" className="iconbtn" aria-label={`Edit ${label.toLowerCase()}`} title="Edit" onClick={() => { setState('editing'); setText(shown === null ? '' : String(shown)) }}><Icon name="edit" size={14} /></button>
          </span>
        )}
        <span id={`${id}-msg`} className={`small istate${state === "failed" ? " bad" : state === "saved" ? " ok" : ""}`} role="status">
          {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved, from today' : state === 'failed' ? err : ''}
        </span>
      </dd>
    </div>
  )
}
