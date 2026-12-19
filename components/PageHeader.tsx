import Link from 'next/link'
import { Icon } from './Icon'

// One heading block for every coach page: optional back link, title, a line of context, and the
// page's own buttons on the right (they wrap underneath on narrow screens).
export function PageHeader({ title, sub, actions, back, badge, children }: {
  title: React.ReactNode
  sub?: React.ReactNode
  actions?: React.ReactNode
  back?: { href: string; label: string }
  badge?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <header className="pagehead">
      {back ? <Link className="backlink" href={back.href}><Icon name="arrowLeft" size={16} /> {back.label}</Link> : null}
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
export function EmptyState({ icon = 'inbox', title, children, action }: {
  icon?: Parameters<typeof Icon>[0]['name']
  title: string
  children?: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div className="emptystate">
      <span className="emptyicon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <h2>{title}</h2>
      {children ? <div className="emptybody">{children}</div> : null}
      {action ? <div className="emptyacts">{action}</div> : null}
    </div>
  )
}
