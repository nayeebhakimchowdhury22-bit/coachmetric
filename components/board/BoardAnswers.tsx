'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { answerEvent, voteOnPoll } from '@/app/actions/board'
import { answerSummary, pollShares } from '@/lib/app/board'
import { Icon } from '../Icon'

// A client's answer to an event. Answering again changes it in place. `preview` shows the buttons without saving.
export function RsvpControl({ ws, item, mine, counts, open, preview = false }: {
  ws: string; item: string; mine: 'going' | 'not_going' | null; counts: Record<string, number>; open: boolean; preview?: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  // The saved answer shows at once; the page's own figures take over when the refresh arrives.
  const [saved, setSaved] = useState<{ mine: 'going' | 'not_going'; counts: Record<string, number> } | null>(null)
  const view = saved && saved.mine !== mine ? saved : { mine, counts }
  const answer = (r: 'going' | 'not_going') => start(async () => {
    if (preview) return
    setMsg(null)
    try {
      const res = await answerEvent(ws, item, r)
      if (!res.ok) return setMsg(res.error)
      const next = { ...view.counts }
      if (view.mine) next[view.mine] = Math.max(0, (next[view.mine] ?? 1) - 1)
      next[r] = (next[r] ?? 0) + 1
      setSaved({ mine: r, counts: next })
      setMsg(r === 'going' ? "Thanks, you're down as going." : "Thanks, your coach knows you can't make it.")
      router.refresh()
    } catch { setMsg("We couldn't save that. Try again.") }
  })
  const summary = answerSummary('event', new Map(Object.entries(view.counts)))
  return (
    <div className="banswer">
      <h2 className="banswerq" id={`q-${item}`}>{open ? 'Can you come?' : 'Answers are closed'}</h2>
      {open ? (
        <div className="bchoices" role="group" aria-labelledby={`q-${item}`}>
          <button type="button" className="bchoice" aria-pressed={view.mine === 'going'} disabled={pending || preview} onClick={() => answer('going')}>
            <Icon name="checkCircle" size={18} />Going
          </button>
          <button type="button" className="bchoice" aria-pressed={view.mine === 'not_going'} disabled={pending || preview} onClick={() => answer('not_going')}>
            <Icon name="x" size={18} />Can&apos;t make it
          </button>
        </div>
      ) : view.mine ? <p>You said: <strong>{view.mine === 'going' ? 'Going' : "Can't make it"}</strong></p> : <p className="muted">The event has started.</p>}
      <p className="small muted">{summary}{open && view.mine ? ' · You can change your answer until it starts.' : ''}</p>
      <p role="status" className="small">{msg}</p>
    </div>
  )
}

// A client's vote. One vote per poll; voting again moves it. Results (counts, no names) show once they have voted.
export function PollControl({ ws, item, options, mine, counts, preview = false }: {
  ws: string; item: string; options: { id: string; label: string }[]; mine: string | null; counts: Record<string, number>; preview?: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  const [pick, setPick] = useState<string | null>(mine)
  // The saved vote shows at once; the page's own figures take over when the refresh arrives.
  const [saved, setSaved] = useState<{ mine: string; counts: Record<string, number> } | null>(null)
  const view = saved && saved.mine !== mine ? saved : { mine, counts }
  const shares = pollShares(options, new Map(Object.entries(view.counts)))
  const total = shares.reduce((a, s) => a + s.n, 0)
  const vote = () => start(async () => {
    if (preview || !pick) return
    setMsg(null)
    try {
      const res = await voteOnPoll(ws, item, pick)
      if (!res.ok) return setMsg(res.error)
      const next = { ...view.counts }
      if (view.mine) next[view.mine] = Math.max(0, (next[view.mine] ?? 1) - 1)
      next[pick] = (next[pick] ?? 0) + 1
      setSaved({ mine: pick, counts: next })
      setChanging(false); setMsg(view.mine ? 'Vote changed.' : 'Thanks for voting.')
      router.refresh()
    } catch { setMsg("We couldn't save that. Try again.") }
  })
  const mineNow = view.mine
  if (mineNow && !changing) {
    return (
      <div className="banswer">
        <h2 className="banswerq">Results so far</h2>
        <ul className="bresults">
          {options.map((o) => {
            const s = shares.find((x) => x.id === o.id)!
            return (
              <li key={o.id} className={o.id === mineNow ? 'mine' : undefined}>
                <span className="brlabel">{o.label}{o.id === mineNow ? <span className="sbadge reviewed">Your vote</span> : null}</span>
                <span className="brpct">{s.pct}%</span>
                <span className="brbar" aria-hidden="true"><span style={{ width: `${s.pct}%` }} /></span>
              </li>
            )
          })}
        </ul>
        <p className="small muted">{total} {total === 1 ? 'vote' : 'votes'}. Names are only shown to your coach.</p>
        <p><button type="button" className="link" onClick={() => { setPick(mineNow); setChanging(true); setMsg(null) }}>Change my vote</button></p>
        <p role="status" className="small">{msg}</p>
      </div>
    )
  }
  return (
    <form className="banswer" onSubmit={(e) => { e.preventDefault(); vote() }}>
      <fieldset>
        <legend className="banswerq">Your vote</legend>
        <div className="bopts">
          {options.map((o) => (
            <label key={o.id} className="bopt">
              <input type="radio" name={`poll-${item}`} value={o.id} checked={pick === o.id} onChange={() => setPick(o.id)} disabled={preview} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="bactions">
        <button className="btn" type="submit" disabled={pending || !pick || preview}>{mineNow ? 'Change vote' : 'Vote'}</button>
        {changing ? <button type="button" className="link" onClick={() => { setChanging(false); setPick(mineNow) }}>Keep my vote</button> : null}
      </p>
      <p className="small muted">One vote each. Your coach sees who voted for what; other clients only see totals.</p>
      <p role="status" className="small">{msg}</p>
    </form>
  )
}
