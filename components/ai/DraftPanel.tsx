'use client'
import { fallbackText } from '@/lib/ai/fallback'
import Link from 'next/link'
import { useRef, useState, useTransition } from 'react'
import { draftCheckinReply, noteDraftUse, type DraftResult } from '@/app/actions/ai'

type Style = 'balanced' | 'short' | 'warm' | 'direct'
const NAMES: Record<Style, string> = { balanced: 'Your style', short: 'Shorter', warm: 'Warmer', direct: 'More direct' }

// C: a suggested reply, kept apart from the coach's own note. Insert copies it into the note only when the note is
// empty (or adds it below, on request); it never overwrites, never saves on its own and never sends.
export function DraftPanel({ ws, checkinId, clientId, clientName, noteEmpty, onInsert }: {
  ws: string; checkinId: string; clientId: string; clientName: string; noteEmpty: boolean; onInsert: (text: string, mode: 'replace' | 'append') => void
}) {
  const [res, setRes] = useState<DraftResult | null>(null)
  const [style, setStyle] = useState<Style>('balanced')
  const [edits, setEdits] = useState<Partial<Record<Style, string>>>({})
  const [at, setAt] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const seq = useRef(0)
  const gen = () => {
    const my = ++seq.current
    start(async () => {
      try {
        const r = await draftCheckinReply(ws, checkinId)
        if (my !== seq.current || (r.ok && r.checkinId !== checkinId)) return
        setRes(r); setEdits({}); setAt(new Date().toISOString())
        if (r.ok) setStyle(r.draft.preferred)
      } catch { if (my === seq.current) setRes({ ok: false, error: 'We couldn’t reach the server. You can still write your own reply.' }) }
    })
  }
  const d = res?.ok ? res.draft : null
  const text = d ? edits[style] ?? d.variants[style] : ''
  return (
    <div className="aidraft" data-ai="draft">
      <div className="aihead" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: 13 }}>Suggested reply for {clientName}</strong>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button type="button" className="btn small secondary" onClick={gen} disabled={pending}>{pending ? 'Drafting…' : d ? 'Regenerate' : 'Draft reply'}</button>
        </span>
      </div>
      {res && !res.ok ? <p className="small" role="alert">{res.error}</p> : null}
      {!d && !pending && !(res && !res.ok) ? <p className="small muted">A suggestion from this check-in and the week’s records. It stays here until you insert it, and only goes to {clientName} when you press Send.</p> : null}
      {d ? (
        <>
          {d.concern ? <p className="aiflag" role="note">This check-in mentions pain or injury. Read it yourself before replying; the suggestion proposes no training or nutrition change.</p> : null}
          <div className="aivariants" role="group" aria-label="Version">
            {(Object.keys(NAMES) as Style[]).map((k) => <button key={k} type="button" aria-pressed={style === k} onClick={() => setStyle(k)}>{NAMES[k]}</button>)}
          </div>
          <label className="sr" htmlFor={`ai-draft-${checkinId}`}>Suggested reply, editable</label>
          <textarea id={`ai-draft-${checkinId}`} value={text} maxLength={1200} onChange={(e) => setEdits((x) => ({ ...x, [style]: e.target.value }))} />
          <div className="row" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {noteEmpty
              ? <button type="button" className="btn small" onClick={() => { onInsert(text, 'replace'); void noteDraftUse(ws, clientId, 'draft_inserted') }} disabled={!text.trim()}>Insert draft</button>
              : <button type="button" className="btn small secondary" onClick={() => { onInsert(text, 'append'); void noteDraftUse(ws, clientId, 'draft_inserted') }} disabled={!text.trim()} title="Your note already has text; this adds the draft below it">Add below your note</button>}
            <button type="button" className="btn small quiet" onClick={() => { seq.current++; setRes(null); setEdits({}); void noteDraftUse(ws, clientId, 'draft_discarded') }}>Discard</button>
          </div>
          <p className="aimeta">
            <span>{d.source === 'model' ? `Worded by AI (${d.model}), checked against your records` : 'Written from your records by fixed rules'}</span>
            {fallbackText(d.fallback) ? <span>{fallbackText(d.fallback)}</span> : null}
            {at ? <span>Drafted {new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span> : null}
          </p>
          {d.facts.length ? (
            <details className="aisrc"><summary>Based on {d.facts.length} fact{d.facts.length === 1 ? '' : 's'} (not sent)</summary>
              <ul>{d.facts.map((f) => <li key={f.id}><Link href={f.href}>{f.metric}</Link>: {f.text}</li>)}</ul>
            </details>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
