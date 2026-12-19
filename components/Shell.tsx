'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { SearchShortcut } from './SearchShortcut'
import { Icon, Logo } from './Icon'
import type { NavSection, Tab } from './tabs'

// Shared frame. Desktop: a sidebar with sections. Phone: a compact top bar and a bottom tab bar.
// It is one <nav>, restyled by width, so links never appear twice. Purely navigation; no data.
export function Shell({ title, role, person, sections, footer, search, brand, alerts, children }: {
  // The phone's top bar shows a bell with the unread count (CM18).
  alerts?: { href: string; unread: number }
  search?: { action: string; label: string }
  // Workspace brand colours as CSS custom properties (CM19); absent means the default look.
  brand?: Record<string, string>
  title: string
  role: string
  person: string
  sections: NavSection[]
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const path = usePathname()
  const current = (t: Tab) => (t.exact ? path === t.href : path === t.href || path.startsWith(t.href + '/'))
  const initials = person.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '•'
  return (
    <div className="app" style={brand as React.CSSProperties | undefined}>
      <a className="skip" href="#main">Skip to content</a>
      <aside className="side">
        <Link className="brand" href="/home"><Logo /> <span>CoachMetric</span></Link>
        <div className="wsbox">
          <span className="wsmark" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span>
          <span className="wstext"><strong>{title}</strong><span>{role}</span></span>
        </div>
        {search ? (
          <form className="navsearch" role="search" action={search.action} method="get">
            <Icon name="users" size={16} />
            <input name="q" type="search" placeholder={search.label} aria-label={search.label} aria-keyshortcuts="Control+K Meta+K" maxLength={80} autoComplete="off" />
            <kbd className="kbd" aria-hidden="true">Ctrl K</kbd>
            <SearchShortcut />
          </form>
        ) : null}
        <nav aria-label="Main" className="nav">
          {sections.map((s) => (
            <div className="navsec" key={s.title}>
              <p className="navtitle">{s.title}</p>
              {s.tabs.map((t) => (
                <Link key={t.href} href={t.href} className={t.mobile ? 'm' : undefined} aria-current={current(t) ? 'page' : undefined}>
                  <Icon name={t.icon} />
                  <span className="lbl">{t.short ? <><span className="long">{t.label}</span><span className="short">{t.short}</span></> : t.label}</span>
                  {t.badge ? <span className="badge" aria-label={`${t.badge} waiting`}>{t.badge}</span> : null}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="me">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <span className="metext"><strong>{person}</strong><span>{role}</span></span>
          {footer}
        </div>
      </aside>
      <header className="mtop">
        <Link className="brand" href="/home"><Logo size={28} id="cm-logo-m" /> <span>CoachMetric</span></Link>
        <span className="ws">{title}</span>
        {alerts ? (
          <Link className="bell" href={alerts.href} aria-label={alerts.unread ? `Alerts, ${alerts.unread} new` : 'Alerts'} aria-current={path === alerts.href ? 'page' : undefined}>
            <Icon name="bell" size={22} />{alerts.unread ? <span className="badge" aria-hidden="true">{alerts.unread > 99 ? '99+' : alerts.unread}</span> : null}
          </Link>
        ) : null}
        <details className="menu">
          <summary aria-label="Account"><span className="avatar sm" aria-hidden="true">{initials}</span></summary>
          <div className="menupop">
            <strong>{person}</strong>
            <span className="muted small">{role}</span>
            {/* Pages that don't fit in the phone's bottom bar. */}
            {sections.flatMap((x) => x.tabs).filter((t) => !t.mobile).map((t) => (
              <Link key={t.href} className="menulink" href={t.href} aria-current={current(t) ? 'page' : undefined}>
                <Icon name={t.icon} size={18} /> {t.label}{t.badge ? <span className="badge">{t.badge > 99 ? '99+' : t.badge}</span> : null}
              </Link>
            ))}
            {footer}
          </div>
        </details>
      </header>
      <main id="main" className="content">{children}</main>
    </div>
  )
}
