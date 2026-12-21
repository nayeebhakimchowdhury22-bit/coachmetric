'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveAiSettings } from '@/app/actions/ai'

type S = { enabled: boolean; reply_style: 'balanced' | 'warm' | 'direct' | 'short'; summary_words: number; adherence_drop_pts: number; adherence_min_opps: number; plateau_min_exposures: number; plateau_min_days: number; quiet_days: number }
const NUM: { k: Exclude<keyof S, 'enabled' | 'reply_style'>; label: string; min: number; max: number; hint: string }[] = [
  { k: 'adherence_drop_pts', label: 'Adherence drop to flag, points', min: 5, max: 60, hint: 'Last 14 days against the 14 before.' },
  { k: 'adherence_min_opps', label: 'Fewest planned items to compare', min: 2, max: 14, hint: 'Below this, it says there is not enough data.' },
  { k: 'plateau_min_exposures', label: 'Sessions before a plateau', min: 3, max: 10, hint: 'Same exercise and rep range.' },
  { k: 'plateau_min_days', label: 'Days those sessions must span', min: 14, max: 90, hint: '' },
  { k: 'quiet_days', label: 'Quiet days before flagging', min: 3, max: 21, hint: 'With at least two items due.' },
  { k: 'summary_words', label: 'Summary length, words', min: 60, max: 200, hint: '' },
]

// The workspace switch for AI assistance, how replies are drafted, and the rule thresholds. Owner only.
export function AiSettingsForm({ ws, initial, version, provider }: { ws: string; initial: S; version: number; provider: { configured: boolean; model: string | null } }) {
  const router = useRouter()
  const [s, setS] = useState<S>(initial)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof S>(k: K, v: S[K]) => setS((x) => ({ ...x, [k]: v }))
  return (
    <form className="aiset" onSubmit={(e) => {
      e.preventDefault()
      setMsg(null)
      start(async () => {
        const res = await saveAiSettings(ws, s).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }))
        if (res.ok) { setMsg({ ok: true, text: `AI settings saved. Rules version ${res.version}.` }); router.refresh() }
        else setMsg({ ok: false, text: res.error })
      })
    }}>
      <label className="check"><input type="checkbox" checked={s.enabled} onChange={(e) => set('enabled', e.target.checked)} /> Turn on AI assistance for this workspace</label>
      <p className="small muted">Adds weekly summaries, adherence, plateau and engagement flags, reply drafts, programme suggestions and questions about your clients. Clients never see any of it, and nothing is sent or changed without you.</p>
      <p className="small muted" id="ai-provider">
        {provider.configured ? <>Wording: written by an AI model ({provider.model}). Figures are checked against your records first; if a check fails the fixed-rules text is used.</>
          : <>Wording: fixed rules. No AI provider is set up for this site, so summaries and drafts are written from templates. Every figure and flag works the same.</>}
      </p>
      <label htmlFor="ai-style">Reply draft style</label>
      <select id="ai-style" value={s.reply_style} onChange={(e) => set('reply_style', e.target.value as S['reply_style'])}>
        <option value="balanced">Balanced</option><option value="warm">Warmer</option><option value="direct">More direct</option><option value="short">Shorter</option>
      </select>
      <details>
        <summary>Rules</summary>
        <div className="aigrid">
          {NUM.map((n) => (
            <div key={n.k}>
              <label htmlFor={`ai-${n.k}`}>{n.label}</label>
              <input id={`ai-${n.k}`} type="number" inputMode="numeric" min={n.min} max={n.max} value={s[n.k]} onChange={(e) => set(n.k, Number(e.target.value))} />
              <p className="small muted">{n.min} to {n.max}.{n.hint ? ` ${n.hint}` : ''}</p>
            </div>
          ))}
        </div>
        <p className="small muted">Rules version {version}. Changing a number starts a new version; earlier summaries keep the version they were made with.</p>
      </details>
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save AI settings'}</button>
      <p role="status" aria-live="polite" className={msg && !msg.ok ? 'error' : 'small muted'}>{msg?.text ?? ''}</p>
    </form>
  )
}
