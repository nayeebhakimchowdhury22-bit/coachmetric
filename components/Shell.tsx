'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSyncExternalStore } from 'react'

import { SearchShortcut } from './SearchShortcut'
import { Icon, Logo } from './Icon'
import type { NavSection, Tab } from './tabs'

// Which sidebar sections the person has folded away, kept in this browser only.
const KEY = 'cm-nav-closed'
const EVENT = 'cm-nav-closed'
const subscribe = (fn: () => void) => {
  window.addEventListener('storage', fn)
  window.addEventListener(EVENT, fn)
  return () => { window.removeEventListener('storage', fn); window.removeEventListener(EVENT, fn) }
}
const read = () => { try { return localStorage.getItem(KEY) ?? '[]' } catch { return '[]' } }
const parse = (s: string): string[] => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [] } catch { return [] } }

// Shared frame. Tablet and desktop: a sidebar with foldable sections and a fixed account area.
// Phone: a compact top bar and a bottom tab bar. It is one <nav>, restyled by width, so links never
// appear twice. Purely navigation; no data.
export function Shell({ title, role, person, sections, footer, search, brand, alerts, wide, children }: {
  // The phone's top bar shows a bell with the unread count (CM18).
  alerts?: { href: string; unread: number }
  search?: { action: string; label: string }
  // Workspace brand colours as CSS custom properties (CM19); absent means the default look.
  brand?: Record<string, string>
  // Coach portal: pages use the full width of the screen.
  wide?: boolean
  title: string
  role: string
  person: string
  sections: NavSection[]
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const path = usePathname()
  const closed = parse(useSyncExternalStore(subscribe, read, () => '[]'))
  const toggle = (name: string) => {
    const next = closed.includes(name) ? closed.filter((x) => x !== name) : [...closed, name]
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode: the fold just doesn't persist */ }
    window.dispatchEvent(new Event(EVENT))
  }
  const under = (href: string) => path === href || path.startsWith(href + '/')
  const current = (t: Tab) => (t.exact ? path === t.href : under(t.href) || (t.also ?? []).some(under))
  const initials = person.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '•'
  const count = (n: number) => (n > 99 ? '99+' : String(n))
  return (
    <div className={wide ? 'app wide' : 'app'} style={brand as React.CSSProperties | undefined}>
      <a className="skip" href="#main">Skip to content</a>
      <aside className="side">
        <div className="sidetop">
          <Link className="brand" href="/home"><Logo size={30} /> <span>CoachMetric</span></Link>
          {search ? (
            <form className="navsearch" role="search" action={search.action} method="get">
              <Icon name="search" size={16} />
              <input name="q" type="search" placeholder={search.label} aria-label={search.label} aria-keyshortcuts="Control+K Meta+K" maxLength={80} autoComplete="off" />
              <kbd className="kbd" aria-hidden="true">Ctrl K</kbd>
              <SearchShortcut />
            </form>
          ) : null}
        </div>
        <nav aria-label="Main" className="nav">
          {sections.map((s, i) => {
            const shut = closed.includes(s.title)
            const waiting = s.tabs.reduce((n, t) => n + (t.badge ?? 0), 0)
            const id = `navsec-${i}`
            return (
              <div className={shut ? 'navsec shut' : 'navsec'} key={s.title}>
                <button type="button" className="navtitle" aria-expanded={!shut} aria-controls={id} onClick={() => toggle(s.title)}>
                  <span>{s.title}</span>
                  {shut && waiting ? <span className="badge" aria-label={`${waiting} waiting`}>{count(waiting)}</span> : null}
                  <Icon name="chevronDown" size={14} />
                </button>
                <div className="navitems" id={id}>
                  {s.tabs.map((t) => (
                    <Link key={t.href} href={t.href} className={t.mobile ? 'm' : undefined} aria-current={current(t) ? 'page' : undefined}>
                      <Icon name={t.icon} size={19} />
                      <span className="lbl">{t.short ? <><span className="long">{t.label}</span><span className="short">{t.short}</span></> : t.label}</span>
                      {t.badge ? <span className="badge" aria-label={`${t.badge} waiting`}>{count(t.badge)}</span> : null}
                    </Link>
                  ))}
                </div>
              </div>
            )
          })}
        </nav>
        <div className="me">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <span className="metext"><strong>{person}</strong><span title={role}>{title}</span></span>
          {footer}
        </div>
      </aside>
      <header className="mtop">
        <Link className="brand" href="/home"><Logo size={28} id="cm-logo-m" /> <span>CoachMetric</span></Link>
        <span className="ws">{title}</span>
        {alerts ? (
          <Link className="bell" href={alerts.href} aria-label={alerts.unread ? `Alerts, ${alerts.unread} new` : 'Alerts'} aria-current={path === alerts.href ? 'page' : undefined}>
            <Icon name="bell" size={22} />{alerts.unread ? <span className="badge" aria-hidden="true">{count(alerts.unread)}</span> : null}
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
                <Icon name={t.icon} size={18} /> {t.label}{t.badge ? <span className="badge">{count(t.badge)}</span> : null}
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
