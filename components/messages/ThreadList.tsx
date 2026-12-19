import Link from 'next/link'
import type { ThreadItem } from '@/lib/app/message-list'

const when = (iso: string, tz: string, today: string) => {
  const d = new Date(iso)
  return d.toLocaleDateString('en-CA', { timeZone: tz }) === today
    ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: tz })
}

// Conversations, newest first. Unread ones are bold with a dot and say so to screen readers.
export function ThreadList({ ws, items, current, tz, today }: { ws: string; items: ThreadItem[]; current?: string; tz: string; today: string }) {
  return (
    <ul className="threadlist">
      {items.map((t) => (
        <li key={t.id}>
          <Link href={`/coach/${ws}/messages/${t.id}`} className={t.unread ? 'thread unread' : 'thread'} aria-current={current === t.id ? 'page' : undefined}>
            <span className="avatar sm" aria-hidden="true">{t.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</span>
            <span className="threadtext">
              <span className="threadname">{t.name}{t.unread ? <span className="sr"> (unread)</span> : null}{!t.enabled ? <span className="sbadge">{t.archived ? 'Paused' : 'Off'}</span> : null}</span>
              <span className="threadprev">{t.preview ? <>{t.fromCoach ? 'You: ' : ''}{t.preview}</> : <span className="muted">No messages yet</span>}</span>
            </span>
            <span className="threadwhen">{t.last ? <time dateTime={t.last}>{when(t.last, tz, today)}</time> : null}{t.unread ? <span className="dot" aria-hidden="true" /> : null}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
