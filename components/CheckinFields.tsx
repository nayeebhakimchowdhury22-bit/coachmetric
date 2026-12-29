'use client'
import { TEXT_MAX, type AnswerValue, type FormQuestion } from '@/lib/app/forms'

// Renders one check-in question by field type. Used by the client form and the coach's preview.
export function CheckinField({ q, value, onChange, disabled = false }: {
  q: FormQuestion; value: AnswerValue | undefined; onChange: (v: AnswerValue | undefined) => void; disabled?: boolean
}) {
  const legend = <legend>{q.prompt}{!q.required ? <span className="muted small"> (optional)</span> : null}</legend>
  if (q.kind === 'scale5' || q.kind === 'scale10') {
    const n = q.kind === 'scale5' ? 5 : 10
    return (
      <fieldset className="choices scale" disabled={disabled}>
        {legend}
        <div className={`scalerow s${n}`}>
          {Array.from({ length: n }, (_, i) => i + 1).map((v) => (
            <label key={v}><input type="radio" name={q.key} checked={value === v} onChange={() => onChange(v)} /><span>{v}</span></label>
          ))}
        </div>
        <div className="scaleends small muted"><span>Low</span><span>High</span></div>
      </fieldset>
    )
  }
  if (q.kind === 'text') {
    const text = typeof value === 'string' ? value : ''
    return (
      <fieldset className="choices freetext" disabled={disabled}>
        {legend}
        <textarea rows={3} maxLength={TEXT_MAX} value={text} aria-label={q.prompt} placeholder="Write your answer"
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)} />
        {TEXT_MAX - text.length <= 100 ? <span className="small muted">{TEXT_MAX - text.length} characters left</span> : null}
      </fieldset>
    )
  }
  if (q.kind === 'number') {
    return (
      <fieldset className="choices" disabled={disabled}>
        {legend}
        <label className="numfield">
          <input type="number" inputMode="decimal" min={q.min ?? undefined} max={q.max ?? undefined} step="any"
            value={typeof value === 'number' ? value : ''} aria-label={q.prompt}
            onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
          {q.unit ? <span className="muted">{q.unit}</span> : null}
        </label>
        <span className="small muted">Between {q.min} and {q.max}{q.unit ? ` ${q.unit}` : ''}</span>
      </fieldset>
    )
  }
  if (q.kind === 'multi') {
    const set = Array.isArray(value) ? value : []
    return (
      <fieldset className="choices" disabled={disabled}>
        {legend}
        {q.options.map((o) => (
          <label key={o.key}>
            <input type="checkbox" checked={set.includes(o.key)}
              onChange={() => { const next = set.includes(o.key) ? set.filter((x) => x !== o.key) : [...set, o.key]; onChange(next.length ? next : undefined) }} />
            <span>{o.label}</span>
          </label>
        ))}
      </fieldset>
    )
  }
  return (
    <fieldset className={`choices ${q.kind === 'yesno' ? 'yesno' : ''}`} disabled={disabled}>
      {legend}
      {q.options.map((o) => (
        <label key={o.key}>
          <input type="radio" name={q.key} value={o.key} checked={value === o.key} onChange={() => onChange(o.key)} />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  )
}
