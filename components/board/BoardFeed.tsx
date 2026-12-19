import { BoardCard, type FeedItem } from './BoardView'
import { isPast, sortFeed } from '@/lib/app/board'

// The client's board: pinned items, then events still to come (soonest first), then everything else, newest first.
// `base` is where an item opens: the client's own board, or the coach's preview.
export function BoardFeed({ items, base, tz, states }: { items: FeedItem[]; base: string; tz: string; states: Map<string, string> }) {
  const pinned = sortFeed(items.filter((i) => i.pinned))
  const coming = items.filter((i) => !i.pinned && i.kind === 'event' && !isPast(i))
    .sort((a, b) => (a.starts_at ?? '').localeCompare(b.starts_at ?? '') || a.id.localeCompare(b.id))
  const rest = sortFeed(items.filter((i) => !i.pinned && !(i.kind === 'event' && !isPast(i))))
  const list = (title: string, rows: FeedItem[]) => rows.length ? (
    <section className="bsection" aria-label={title}>
      <h2 className="bsechead">{title}</h2>
      <ul className="bcards">{rows.map((i) => <BoardCard key={i.id} item={i} href={`${base}/${i.id}`} tz={tz} state={states.get(i.id)} />)}</ul>
    </section>
  ) : null
  return <>{list('Pinned', pinned)}{list('Coming up', coming)}{list('Latest', rest)}</>
}

// The client's own answer, in a few words, for the list.
export function answerState(kind: string, mine: { vote?: boolean; rsvp?: string }, open: boolean): string | undefined {
  if (kind === 'poll') return mine.vote ? 'Voted' : 'Vote now'
  if (kind === 'event') {
    if (mine.rsvp === 'going') return "You're going"
    if (mine.rsvp === 'not_going') return "Can't make it"
    return open ? 'Reply' : undefined
  }
  return undefined
}
