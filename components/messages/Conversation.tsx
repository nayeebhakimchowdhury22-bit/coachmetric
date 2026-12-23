'use client'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { Icon } from '@/components/Icon'
import { refreshMessages, sendMessage } from '@/app/actions/messages'
import { byDay, linkify, mergeMsgs, MESSAGE_MAX, timeOf, type Msg } from '@/lib/app/messages'

const EVERY = 15_000

// One conversation, for either side. Plain text only; web links open in a new tab with no referrer.
// While the page is on screen it asks for new messages every 15 seconds (and straight away when the
// person comes back to the tab), so there is no always-open connection and nothing runs in the background.
export function Conversation({ ws, client, coach, tz, initial, enabled: on, me, other, more, closedNote }: {
  ws: string; client: string; coach: boolean; tz: string; initial: Msg[]; enabled: boolean
  me: string; other: string; more: boolean; closedNote: string
}) {
  const [msgs, setMsgs] = useState(initial)
  const [enabled, setEnabled] = useState(on)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [heard, setHeard] = useState('')
  const [pending, start] = useTransition()
  const chat = useRef<HTMLDivElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const last = msgs.length ? msgs[msgs.length - 1].created_at : null
  const lastRef = useRef(last)
  lastRef.current = last

  // Wide screens scroll the messages inside their box; phones scroll the page. Ending on the whole chat, not the
  // last message, keeps the message box in view below it.
  const scrollDown = (smooth: boolean) => {
    const behavior = smooth ? 'smooth' : 'instant'
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior })
    chat.current?.scrollIntoView({ block: 'end', behavior })
  }
  // Once the new message is on the page, not before, or the scroll stops one message short.
  const seen = useRef(0)
  useEffect(() => { if (msgs.length !== seen.current) scrollDown(seen.current > 0); seen.current = msgs.length }, [msgs.length])

  const poll = useCallback(async () => {
    if (document.visibilityState !== 'visible') return
    const r = await refreshMessages(ws, client, lastRef.current, coach).catch(() => ({ ok: false as const }))
    if (!r.ok) return
    setEnabled(r.enabled)
    setMsgs((shown) => {
      const next = mergeMsgs(shown, r.msgs)
      if (next !== shown) {
        const theirs = next.slice(shown.length).filter((m) => m.from_coach !== coach)
        if (theirs.length) setHeard(theirs.length === 1 ? `New message from ${other}` : `${theirs.length} new messages from ${other}`)
      }
      return next
    })
  }, [ws, client, coach, other])

  useEffect(() => {
    const t = setInterval(poll, EVERY)
    const back = () => { if (document.visibilityState === 'visible') void poll() }
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back) }
  }, [poll])

  const send = () => {
    const body = text.trim()
    if (!body || pending) return
    setErr('')
    start(async () => {
      const r = await sendMessage(ws, client, body).catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection and try again.' }))
      if (!r.ok) { setErr(r.error); if (r.error.startsWith('Messages are turned off')) setEnabled(false); return }
      setText('')
      setMsgs((shown) => mergeMsgs(shown, r.msgs))
      requestAnimationFrame(() => box.current?.focus({ preventScroll: true }))
    })
  }

  const left = MESSAGE_MAX - text.length
  return (
    <div className="chat" ref={chat}>
      <div className="chatlog" ref={log} role="log" aria-label={`Conversation with ${other}`} aria-live="off">
        {more ? <p className="small muted chatmore">Showing the latest 200 messages. Download your data for the full history.</p> : null}
        {msgs.length === 0 ? <p className="chatempty muted">{enabled ? `No messages yet. Say hello to ${other}.` : 'No messages yet.'}</p> : null}
        {byDay(msgs, tz).map((g) => (
          <section key={g.day} aria-label={g.label}>
            <h3 className="chatday"><span>{g.label}</span></h3>
            <ol className="bubbles">
              {g.msgs.map((m) => {
                const mine = m.from_coach === coach
                return (
                  <li key={m.id} className={mine ? 'bubble mine' : 'bubble'}>
                    <span className="sr">{mine ? me : other}: </span>
                    <p>{linkify(m.body).map((p, i) => 'href' in p
                      ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow" className="link">{p.text}</a>
                      : <span key={i}>{p.text}</span>)}</p>
                    <time dateTime={m.created_at}>{timeOf(m.created_at, tz)}</time>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
      <p className="sr" role="status" aria-live="polite">{heard}</p>
      {enabled ? (
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send() }}>
          <label className="sr" htmlFor="cm-msg">Message to {other}</label>
          <textarea id="cm-msg" ref={box} rows={1} maxLength={MESSAGE_MAX} value={text} placeholder={`Message ${other}`}
            aria-describedby="cm-msg-hint" aria-invalid={err ? true : undefined}
            onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px` }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() } }} />
          <button className="btn sendbtn" type="submit" disabled={pending || !text.trim()} aria-busy={pending}>
            <Icon name="send" size={18} /><span className="sendlabel">{pending ? 'Sending…' : 'Send'}</span>
          </button>
          <p id="cm-msg-hint" className={err ? 'error composerhint' : 'small muted composerhint'} aria-live="polite">
            {err || (left < 200 ? `${left} characters left` : '')}
          </p>
        </form>
      ) : <p className="chatclosed small muted" role="note">{closedNote}</p>}
    </div>
  )
}
