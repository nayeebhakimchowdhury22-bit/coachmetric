import Link from 'next/link'
import { Icon } from '@/components/Icon'

export type Note = { id: string; coach: string; when: string; week: string; text: string | null; more: number; unread: boolean; video: string | null; actions: number }

// The coach's latest reply, in their own words, on the client's Today. The words lead; one tap opens the whole reply.
export function CoachNote({ ws, note }: { ws: string; note: Note }) {
  const href = `/c/${ws}/checkin?reply=${note.id}`
  const extra = [note.video ? `Video, ${note.video}` : null, note.actions ? `${note.actions} action${note.actions === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')
  return (
    <section className={`cnote ph-only${note.unread ? ' new' : ''}`} aria-labelledby="cnote-h">
      <h2 id="cnote-h">From {note.coach}{note.unread ? <span className="cnote-new">New</span> : null}</h2>
      {note.text ? <blockquote><Link href={href} tabIndex={-1}>{note.text}</Link></blockquote> : null}
      <p className="cnote-m">About your week of {note.week} · {note.when}{extra ? ` · ${extra}` : ''}</p>
      <Link className="cnote-go" href={href}>{note.video ? <><Icon name="play" size={18} /> Watch and read feedback</> : 'Read feedback'}<Icon name="chevron" size={18} /></Link>
    </section>
  )
}
