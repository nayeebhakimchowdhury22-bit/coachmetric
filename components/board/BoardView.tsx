import Link from 'next/link'
import { Icon } from '../Icon'
import { KINDS, eventBadge, eventWhen, excerpt, isPast, linkHost, type BoardItem } from '@/lib/app/board'

// One noticeboard item as a client sees it. No hooks, so the coach's live preview can use it too.
// Body text is plain text: line breaks are kept and nothing in it is treated as markup.
export type ViewItem = Pick<BoardItem, 'kind' | 'title' | 'body' | 'link_url' | 'starts_at' | 'ends_at' | 'time_zone' | 'place' | 'pinned' | 'published_at'>

const dateText = (iso: string | null, tz: string) => iso
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso)) : ''

export function BoardView({ item, tz, heading = 'h1', children }: { item: ViewItem; tz: string; heading?: 'h1' | 'h2'; children?: React.ReactNode }) {
  const k = KINDS[item.kind]
  const H = heading
  const host = linkHost(item.link_url)
  return (
    <article className={`bitem k-${item.kind}`}>
      <div className="bmeta">
        <span className="bkind"><Icon name={k.icon} size={15} />{k.label}</span>
        {item.pinned ? <span className="bpin"><Icon name="pin" size={14} />Pinned</span> : null}
        {item.published_at ? <span className="muted">{dateText(item.published_at, tz)}</span> : null}
      </div>
      <H className="btitle">{item.title || `Your ${k.label.toLowerCase()}`}</H>
      {item.kind === 'event' ? (
        <dl className="bevent">
          <div><dt><Icon name="clock" size={16} /><span className="sr">When</span></dt><dd>{eventWhen(item) || 'Date and time to follow'}{isPast(item) ? <span className="sbadge muted">Finished</span> : null}</dd></div>
          {item.place ? <div><dt><Icon name="mapPin" size={16} /><span className="sr">Where</span></dt><dd>{item.place}</dd></div> : null}
          {item.link_url ? <div><dt><Icon name="link" size={16} /><span className="sr">Online</span></dt><dd><a href={item.link_url} target="_blank" rel="noopener noreferrer">Join online</a> <span className="small muted">{host}</span></dd></div> : null}
        </dl>
      ) : null}
      {item.body ? <div className="bbody">{item.body}</div> : null}
      {item.link_url && item.kind !== 'event' ? (
        <p className="blink">
          <a className="btn small secondary" href={item.link_url} target="_blank" rel="noopener noreferrer">
            <Icon name={item.kind === 'guide' ? 'video' : 'external'} size={16} />{item.kind === 'guide' ? 'Watch the video' : 'Open the link'}
          </a> <span className="small muted">{host}</span>
        </p>
      ) : null}
      {children}
    </article>
  )
}

export type FeedItem = Pick<BoardItem, 'id' | 'kind' | 'title' | 'body' | 'starts_at' | 'ends_at' | 'time_zone' | 'pinned' | 'published_at' | 'updated_at'>

// A row in the client's board list. `state` is the client's own answer, in words ("You're going").
export function BoardCard({ item, href, tz, state }: { item: FeedItem; href: string; tz: string; state?: string }) {
  const k = KINDS[item.kind]
  const badge = item.kind === 'event' && item.starts_at ? eventBadge(item.starts_at, item.time_zone ?? tz) : null
  const past = isPast(item)
  return (
    <li className={`bcard k-${item.kind}${past ? ' past' : ''}`}>
      {badge ? <span className="bdate" aria-hidden="true"><span>{badge.month}</span><strong>{badge.day}</strong></span>
        : <span className="bglyph" aria-hidden="true"><Icon name={k.icon} size={18} /></span>}
      <span className="bcardtext">
        <Link href={href} className="bcardlink"><strong>{item.title}</strong></Link>
        <span className="small muted">
          {k.label}{item.pinned ? ' · Pinned' : ''}
          {item.kind === 'event' ? ` · ${eventWhen(item)}` : item.published_at ? ` · ${dateText(item.published_at, tz)}` : ''}
        </span>
        {item.kind !== 'event' && item.body ? <span className="small bex">{excerpt(item.body)}</span> : null}
      </span>
      {state ? <span className={`sbadge ${state === 'Vote now' || state === 'Reply' ? 'attn' : 'reviewed'}`}>{state}</span> : null}
    </li>
  )
}
