import Link from 'next/link'
import { Icon } from './Icon'
import { Photo } from './Photo'
import type { PhotoKey } from '@/lib/photos'

// One heading block for every coach page: breadcrumbs (the parent pages), title, an optional short line
// of context, and the page's own buttons on the right (they wrap underneath on narrow screens).
export function PageHeader({ title, sub, actions, back, crumbs, badge, children }: {
  title: React.ReactNode
  sub?: React.ReactNode
  actions?: React.ReactNode
  // The parent page. `crumbs` gives the whole trail when there is more than one level.
  back?: { href: string; label: string }
  crumbs?: { href: string; label: string }[]
  badge?: React.ReactNode
  children?: React.ReactNode
}) {
  const trail = crumbs ?? (back ? [back] : [])
  return (
    <header className="pagehead">
      {trail.length ? (
        <nav className="crumbs" aria-label="Breadcrumb">
          <ol>
            {trail.map((c) => <li key={c.href}><Link href={c.href}>{c.label}</Link></li>)}
            <li aria-current="page" className="sr">{title}</li>
          </ol>
        </nav>
      ) : null}
      <div className="pagerow">
        <div className="pagetext">
          <div className="pagetitle"><h1>{title}</h1>{badge}</div>
          {sub ? <p>{sub}</p> : null}
        </div>
        {actions ? <div className="pageacts">{actions}</div> : null}
      </div>
      {children}
    </header>
  )
}

// A short explained empty state with an optional next step. Used when a list has nothing to show.
// `photo` swaps the icon for a small photo, for the first-run states where a page is still empty.
export function EmptyState({ icon = 'inbox', photo, title, children, action }: {
  icon?: Parameters<typeof Icon>[0]['name']
  photo?: PhotoKey
  title: string
  children?: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div className={photo ? 'emptystate withphoto' : 'emptystate'}>
      {photo
        ? <span className="emptyphoto" aria-hidden="true"><Photo k={photo} sizes="160px" /></span>
        : <span className="emptyicon" aria-hidden="true"><Icon name={icon} size={22} /></span>}
      <h2>{title}</h2>
      {children ? <div className="emptybody">{children}</div> : null}
      {action ? <div className="emptyacts">{action}</div> : null}
    </div>
  )
}
