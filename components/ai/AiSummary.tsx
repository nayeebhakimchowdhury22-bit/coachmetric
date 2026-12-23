'use client'
import Link from 'next/link'
import { useRef, useState, useTransition } from 'react'
import { getSummary, type SummaryResult } from '@/app/actions/ai'
import { fallbackText } from '@/lib/ai/fallback'

type Stored = { period_start: string; period_end: string; body: string; source: string; model: string | null; generated_at: string; coverage: string | null; facts: { id: string; text: string; href: string; metric: string }[] }
const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const short = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

// A: the client's weekly summary. Coach-only. Shows the latest stored week, lets the coach pick an earlier week or
// the week so far, and refresh after late data. A reply that arrives for an older request or another client is
// ignored, so a fast switch can never show one client's summary under another.
export function AiSummary({ ws, clientId, stored, weeks, compact = false, titled = true }: { ws: string; clientId: string; stored: Stored | null; weeks: string[]; compact?: boolean; titled?: boolean }) {
  const [period, setPeriod] = useState<string>(stored ? stored.period_start : 'last')
  const [res, setRes] = useState<SummaryResult | null>(null)
  const [pending, start] = useTransition()
  const seq = useRef(0)
  const load = (p: string, refresh: boolean) => {
    const my = ++seq.current
    start(async () => {
      try {
        const r = await getSummary(ws, clientId, p, refresh)
        if (my !== seq.current || (r.ok && r.clientId !== clientId)) return
        setRes(r)
      } catch { if (my === seq.current) setRes({ ok: false, error: 'We couldn’t reach the server. Try again.' }) }
    })
  }
  const shown = res?.ok ? { body: res.summary.body, source: res.summary.source, model: res.summary.model, at: res.stored?.generated_at ?? null, coverage: res.summary.coverage, facts: res.summary.facts, stale: res.stale, label: `${short(res.summary.period.start)} to ${short(res.summary.period.end)}`, fallback: res.summary.fallback }
    : !res && stored && period === stored.period_start ? { body: stored.body, source: stored.source, model: stored.model, at: stored.generated_at, coverage: stored.coverage ?? '', facts: stored.facts, stale: false, label: `${short(stored.period_start)} to ${short(stored.period_end)}`, fallback: null } : null
  const lines = shown?.body.split('\n') ?? []
  const H = compact ? 'h3' : 'h2'

  return (
    <section className="aibox" aria-labelledby={`ai-sum-${clientId}`} data-ai="summary">
      <div className="aihead">
        <H id={`ai-sum-${clientId}`} className={titled ? undefined : 'sr'}>Weekly summary</H>
        <div className="aiacts">
          <label className="sr" htmlFor={`ai-per-${clientId}`}>Week</label>
          <select id={`ai-per-${clientId}`} value={period} onChange={(e) => { setPeriod(e.target.value); setRes(null); if (e.target.value !== stored?.period_start) load(e.target.value, false) }} disabled={pending}>
            <option value="sofar">Week so far</option>
            {!stored || period === 'last' ? <option value="last">Last week</option> : null}
            {weeks.map((w) => <option key={w} value={w}>Week of {short(w)}</option>)}
          </select>
          <button type="button" className="btn small secondary" onClick={() => load(period, !!shown)} disabled={pending}>{pending ? 'Working…' : shown ? 'Refresh' : 'Summarise'}</button>
        </div>
      </div>
      {res && !res.ok ? <p className="small" role="alert">{res.error}</p> : null}
      {shown ? (
        <>
          {shown.stale ? <p className="aistale">New or changed records since this was written. Refresh to update it.</p> : null}
          <ul className="aibody" aria-live="polite">
            {lines.map((l, i) => { const m = l.match(/^(Week so far|Week|Win|Change|Ask|Next): (.*)$/); return <li key={i}>{m ? <><b>{m[1] === 'Ask' ? 'Ask them' : m[1]}:</b> {m[2]}</> : l}</li> })}
          </ul>
          <p className="aimeta">
            <span>{shown.coverage}</span>
            <span>{shown.source === 'model' ? `Worded by AI (${shown.model}) from the facts below` : 'Written from your records by fixed rules'}</span>
            {res?.ok && fallbackText(res.summary.fallback) ? <span>{fallbackText(res.summary.fallback)}</span> : null}
            {shown.at ? <span>Last updated {fmt(shown.at)}</span> : <span>Not saved (week so far)</span>}
          </p>
          {shown.facts.length ? (
            <details className="aisrc"><summary>Based on {shown.facts.length} fact{shown.facts.length === 1 ? '' : 's'}</summary>
              <ul>{shown.facts.map((f) => <li key={f.id}><Link href={f.href}>{f.metric}</Link>: {f.text}</li>)}</ul>
            </details>
          ) : null}
        </>
      ) : !pending && !(res && !res.ok) ? <p className="small muted">No summary for this week yet. Summaries are written after each week closes, or press Summarise.</p> : null}
    </section>
  )
}
