'use client'
import Link from 'next/link'
import { useRef, useState, useTransition } from 'react'
import { ask, type AskResult } from '@/app/actions/ai'

// G: a question box with a fixed scope. contextKey changes when the coach, workspace or client changes, and the
// parent remounts this box with it, so no answer carries over. Only the newest request may show its answer.
export function AskBox({ ws, clientId, contextKey, label, scopeText, placeholder, examples }: {
  ws: string; clientId: string | null; contextKey: string; label: string; scopeText: string; placeholder: string; examples: string[]
}) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<AskResult | null>(null)
  const [pending, start] = useTransition()
  const seq = useRef(0)
  const go = (text: string) => {
    const my = ++seq.current
    start(async () => {
      try {
        const r = await ask(ws, clientId, text, contextKey)
        if (my !== seq.current || (r.ok && r.contextKey !== contextKey)) return
        setRes(r)
      } catch { if (my === seq.current) setRes({ ok: false, error: 'We couldn’t reach the server. Try again.' }) }
    })
  }
  const id = `ai-ask-${clientId ?? 'all'}`
  const a = res?.ok ? res.answer : null
  return (
    <section className="aibox" aria-labelledby={`${id}-h`} data-ai="ask">
      <div className="aihead"><h3 id={`${id}-h`}>{label}</h3></div>
      <p className="aiscope">{scopeText}</p>
      <form className="aiask" onSubmit={(e) => { e.preventDefault(); if (q.trim().length >= 3) go(q) }}>
        <label className="sr" htmlFor={id}>{label}</label>
        <input id={id} type="text" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder={placeholder} autoComplete="off" />
        <button className="btn small secondary" type="submit" disabled={pending || q.trim().length < 3}>{pending ? 'Checking…' : 'Ask'}</button>
      </form>
      {!res && examples.length ? (
        <p className="small muted">Try: {examples.map((x, i) => <span key={x}>{i ? ' · ' : ''}<button type="button" className="linkbtn" onClick={() => { setQ(x); go(x) }}>{x}</button></span>)}</p>
      ) : null}
      {res && !res.ok ? <p className="small" role="alert">{res.error}</p> : null}
      {a ? (
        <div aria-live="polite" className="aibox">
          {a.ok ? (
            <>
              <p style={{ margin: 0 }}><strong>{a.answer}</strong></p>
              <p className="aimeta"><span>Period: {a.window}</span><span>Out of: {a.sample}</span><span>{res!.ok && res!.source === 'model' ? 'Question read by AI; figures from your records' : 'Answered from your records by fixed rules'}</span></p>
              {a.rows.length ? <ul className="ailist">{a.rows.map((r) => <li key={r.id}><Link href={r.href}>{r.name}</Link><span>{r.value}</span></li>)}</ul> : null}
              {a.listHref ? <p className="small"><Link href={a.listHref}>Open these {a.listCount} in Clients</Link></p> : null}
              {a.caveats.length ? <ul className="aicav">{a.caveats.map((c) => <li key={c}>{c}</li>)}</ul> : null}
            </>
          ) : a.kind === 'clarify' ? (
            <p className="small">{a.message} {a.options?.map((o, i) => <span key={o.id}>{i ? ', ' : ''}<button type="button" className="linkbtn" onClick={() => { const t = `${q} (${o.name})`; setQ(t); go(t) }}>{o.name}</button></span>)}</p>
          ) : <p className="small">{a.message}</p>}
        </div>
      ) : null}
    </section>
  )
}
