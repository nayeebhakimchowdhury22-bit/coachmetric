'use client'
import { PROVIDER, isProvider } from '@/lib/wearables/catalogue'
import { useMetricLog, type MetricLog, type MetricRow } from './use-metric-log'
import { usePhone } from '@/components/client/use-phone'
import { DailyLog, type DailyExtras } from '@/components/client/DailyLog'
import { useMealLog, type MealLogState } from '@/components/client/use-meal-log'
import { MealAnswerForm } from '@/components/client/MealAnswer'
import { Autofill } from '@/components/wearables/Autofill'

export type { MetricRow } from './use-metric-log'

// Each metric keeps one colour, matching the coach's coloured tiles (the word is always shown too).
const METRIC_TONE: Record<string, string> = { steps: 'core', sleep_hours: 'equip', energy: 'cat', hunger: 'chest', body_weight: 'used', weight: 'used' }

// Daily measurements for one date: one list of tappable rows on a phone, the open form on wider screens. Both work
// from the same state and the same save (useMetricLog), and only the one that fits the screen stays mounted.
export function MetricDay({ ws, date, rows, readOnly, extras }: { ws: string; date: string; rows: MetricRow[]; readOnly: boolean; extras: DailyExtras }) {
  const phone = usePhone()
  const meals = useMealLog(ws, date, extras.meals)
  const log = useMetricLog(ws, date, rows, meals.done)
  return (
    <>
      {phone === true ? null : (
        <div className="dk-only">
          {extras.autofill ? <Autofill ws={ws} date={date} data={extras.autofill} stepTarget={rows.find((r) => r.key === 'steps')?.target ?? null} readOnly={readOnly} devicesHref={`/c/${ws}/devices`} /> : null}
          <MetricForm rows={rows} log={log} meals={meals} readOnly={readOnly} />
        </div>
      )}
      {phone === false ? null : <div className="ph-only"><DailyLog ws={ws} date={date} rows={rows} log={log} meals={meals} readOnly={readOnly} extras={extras} /></div>}
    </>
  )
}

// The open form: each field saves on its own when you leave it.
function MetricForm({ rows, log, meals, readOnly }: { rows: MetricRow[]; log: MetricLog; meals: MealLogState; readOnly: boolean }) {
  const { state, setState, status, setStatus, send } = log
  const commit = (r: MetricRow, text: string) => {
    const cur = state[r.key]!
    const value = text.trim() === '' ? null : Number(text)
    if (value !== null && (!Number.isFinite(value) || value < r.min || value > r.max)) {
      setStatus((s) => ({ ...s, [r.key]: `Enter a number from ${r.min} to ${r.max}.` }))
      return
    }
    if (value === cur.saved) return
    void send(r.key, value, cur.version)
  }

  if (!rows.length && !meals.day) return <p className="empty">All measurements are switched off. You can turn them on in Settings.</p>

  const done = rows.filter((r) => state[r.key]?.saved !== null).length + meals.done, of = rows.length + meals.of
  return (
    <div className="dci">
      <div className="dcihead" aria-live="polite">
        <span className="dcicount"><b>{done}</b> of {of} logged</span>
        <span className="dcibar" aria-hidden="true"><i style={{ width: `${of ? Math.round((done / of) * 100) : 0}%` }} /></span>
        {of && done >= of ? <span className="sbadge reviewed">Done</span> : null}
      </div>
      {rows.map((r) => {
        const s = state[r.key]!
        const scale = r.min === 1 && r.max === 5
        const msg = status[r.key] ?? (s.saved === null ? 'Not recorded' : '')
        const bad = !!status[r.key] && !/^(Saving…|Saved|Cleared)$/.test(status[r.key]!)
        return (
          <div className={`dmetric tn-${METRIC_TONE[r.key] ?? 'full'}${s.saved !== null ? ' filled' : ''}`} key={r.key}>
            {scale ? (
              <fieldset className="scale5" disabled={readOnly}>
                <legend>{r.label}{s.source && isProvider(s.source) ? <span className="srcbadge">From {PROVIDER[s.source].label}</span> : null}</legend>
                <div className="scalebtns">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n}>
                      <input type="radio" name={r.key} value={n} checked={s.text === String(n)}
                        onChange={() => { setState((st) => ({ ...st, [r.key]: { ...st[r.key]!, text: String(n) } })); commit(r, String(n)) }} />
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
                  {s.source && isProvider(s.source) ? <span className="srcbadge">From {PROVIDER[s.source].label}</span> : null}
                  {r.target !== null ? <span className="small muted mtarget">Target {r.target.toLocaleString('en-GB')}{r.unit ? ` ${r.unit}` : ''}</span> : null}
                </label>
                <span className="numfield">
                  <input id={`m-${r.key}`} inputMode="decimal" type="number" step={r.step} min={r.min} max={r.max} disabled={readOnly} placeholder="–"
                    enterKeyHint="next" value={s.text} onChange={(e) => setState((st) => ({ ...st, [r.key]: { ...st[r.key]!, text: e.target.value } }))}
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
      {meals.day ? <MealAnswerForm log={meals} readOnly={readOnly} title="Meals from your coach" /> : null}
    </div>
  )
}
