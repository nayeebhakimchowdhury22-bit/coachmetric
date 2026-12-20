'use client'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { Icon, Logo, type IconName } from './Icon'
import type { NavSection, Tab } from './tabs'
import { AccountMenu, type Theme, type WorkspaceLink } from './shell/AccountMenu'
import { NotificationBell } from './shell/NotificationBell'
import { ShortcutsDialog, type Shortcut } from './shell/ShortcutsDialog'
import { Toaster } from './shell/Toaster'
import { closePopovers, useAnchored } from './shell/popover'
import type { PaletteItem } from './shell/CommandPalette'
import type { ShellLogo } from '@/lib/app/logo-check'

// Loaded the first time someone opens it, so pages don't carry it up front.
const CommandPalette = dynamic(() => import('./shell/CommandPalette'), { ssr: false })

// Browser-only preferences: folded sidebar sections and the compact (icons only) sidebar.
const FOLD = 'cm-nav-closed'
const MINI = 'cm-nav-mini'
const EVENT = 'cm-nav-pref'
const subscribe = (fn: () => void) => {
  window.addEventListener('storage', fn)
  window.addEventListener(EVENT, fn)
  return () => { window.removeEventListener('storage', fn); window.removeEventListener(EVENT, fn) }
}
const readKey = (k: string, d: string) => () => { try { return localStorage.getItem(k) ?? d } catch { return d } }
const write = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode: not kept */ } window.dispatchEvent(new Event(EVENT)) }
const parse = (s: string): string[] => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [] } catch { return [] } }
const wideMq = (fn: () => void) => { const m = window.matchMedia('(min-width: 1200px)'); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn) }
const isWide = () => window.matchMedia('(min-width: 1200px)').matches

export type NewItem = { label: string; href: string; icon: IconName }

// The frame around every signed-in page.
// Tablet and desktop: a sidebar (full, or compact icons with tooltips) and, for coaches, a top bar with
// search, "New", notifications and the account menu. Phone: a top bar and a bottom tab bar; coaches get a
// "More" sheet for the rest. One <nav>, restyled by width, so links never appear twice.
export function Shell({ title, role, person, sections, footer, brand, logo, alerts, messages, wide, client, ws, theme = 'system', workspaces = [], newItems = [], newLabel = 'New', children }: {
  // Client portal: the same frame as the coach's, without search, shortcuts or "New". Phone first.
  client?: boolean
  // The coach's own logo (CM19). Clients see it in place of the CoachMetric mark.
  logo?: ShellLogo
  alerts?: { href: string; unread: number }
  // Client portal: the conversation with the coach, when the coach has turned messages on.
  messages?: { href: string; unread: number }
  brand?: Record<string, string>
  // Coach portal: full-width pages, top bar, command palette and shortcuts.
  wide?: boolean
  ws?: string
  theme?: Theme
  workspaces?: WorkspaceLink[]
  newItems?: NewItem[]
  newLabel?: string
  title: string
  role: string
  person: string
  sections: NavSection[]
  footer?: React.ReactNode
  /** @deprecated the coach portal searches from the command palette now */
  search?: { action: string; label: string }
  children: React.ReactNode
}) {
  const path = usePathname()
  const router = useRouter()
  const closed = parse(useSyncExternalStore(subscribe, readKey(FOLD, '[]'), () => '[]'))
  const pref = useSyncExternalStore(subscribe, readKey(MINI, ''), () => '')
  const desk = useSyncExternalStore(wideMq, isWide, () => true)
  const mini = pref === 'mini' || (pref !== 'full' && !desk)
  const [palette, setPalette] = useState(false)
  const [paletteLoaded, setPaletteLoaded] = useState(false)
  // Bumped on every request to open, so a request that lands while the last close is still settling isn't lost.
  const [nonce, setNonce] = useState(0)
  const [keys, setKeys] = useState(false)

  const fold = (name: string) => write(FOLD, JSON.stringify(closed.includes(name) ? closed.filter((x) => x !== name) : [...closed, name]))
  const toggleMini = useCallback(() => write(MINI, mini ? 'full' : 'mini'), [mini])
  const openPalette = useCallback(() => { setPaletteLoaded(true); setPalette(true); setNonce((n) => n + 1) }, [])

  const under = (href: string) => path === href || path.startsWith(href + '/')
  const current = (t: Tab) => (t.exact ? path === t.href : under(t.href) || (t.also ?? []).some(under))
  const tabs = useMemo(() => sections.flatMap((s) => s.tabs), [sections])
  const initials = person.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '•'
  const count = (n: number) => (n > 99 ? '99+' : String(n))
  const settings = tabs.find((t) => t.icon === 'settings')?.href
  const help = tabs.find((t) => t.icon === 'help')?.href

  useAnchored('cm-new', {})
  useAnchored('cm-more', {})
  // A page change closes any open menu.
  useEffect(() => { closePopovers() }, [path])

  const shortcuts: Shortcut[] = useMemo(() => wide ? [
    { group: 'Anywhere', keys: ['Ctrl K'], label: 'Search clients, pages and actions' },
    { group: 'Anywhere', keys: ['/'], label: 'Search' },
    { group: 'Anywhere', keys: ['['], label: 'Collapse or expand the sidebar' },
    { group: 'Anywhere', keys: ['?'], label: 'Show these shortcuts' },
    ...tabs.filter((t) => t.key).map((t) => ({ group: 'Go to', keys: ['G', t.key!.toUpperCase()], label: t.label })),
    { group: 'Lists and reviews', keys: ['J'], label: 'Next item' },
    { group: 'Lists and reviews', keys: ['K'], label: 'Previous item' },
    { group: 'Lists and reviews', keys: ['P'], label: 'Preview the client on the focused row' },
    { group: 'Lists and reviews', keys: ['Ctrl S'], label: 'Save the reply draft' },
  ] : [], [tabs, wide])

  // Keyboard: Ctrl/Cmd+K or / search, [ sidebar, ? shortcuts, G then a letter to go to a page.
  useEffect(() => {
    if (!wide || client) return
    let g = 0
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return }
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(e.target) || document.querySelector('dialog[open]')) return
      if (e.key === '/') { e.preventDefault(); openPalette(); return }
      if (e.key === '?') { e.preventDefault(); setKeys(true); return }
      if (e.key === '[') { e.preventDefault(); toggleMini(); return }
      if (e.key.toLowerCase() === 'g' && !e.shiftKey) { g = Date.now(); return }
      if (g && Date.now() - g < 1500) {
        g = 0
        const t = tabs.find((x) => x.key === e.key.toLowerCase())
        if (t) { e.preventDefault(); router.push(t.href) }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [wide, client, tabs, router, openPalette, toggleMini])

  const paletteItems: PaletteItem[] = useMemo(() => [
    ...newItems.map((n) => ({ id: `new-${n.href}`, group: 'Actions' as const, label: n.label, icon: n.icon, href: n.href })),
    { id: 'theme', group: 'Actions' as const, label: 'Keyboard shortcuts', icon: 'keyboard' as const, run: () => setKeys(true), keywords: 'keys help' },
    { id: 'mini', group: 'Actions' as const, label: mini ? 'Expand the sidebar' : 'Collapse the sidebar', icon: 'panel' as const, run: toggleMini, keywords: 'sidebar compact' },
    ...tabs.map((t) => ({ id: `go-${t.href}`, group: 'Go to' as const, label: t.label, icon: t.icon, href: t.href, hint: t.badge ? `${t.badge} waiting` : undefined })),
  ], [newItems, tabs, mini, toggleMini])

  const cls = ['app', wide ? 'wide' : '', client ? 'client' : '', pref === 'mini' ? 'nav-mini' : pref === 'full' ? 'nav-full' : ''].filter(Boolean).join(' ')
  const more = tabs.filter((t) => !t.mobile && !t.hide)
  return (
    <div className={cls} style={brand as React.CSSProperties | undefined}>
      <a className="skiplink" href="#main">Skip to content</a>
      <aside className="side" aria-label="Sidebar">
        <div className="sidehead">
          {logo && (!wide || client) ? (
            <Link className="brand cobrand" href="/home" aria-label={`${title} home`}><img src={logo.src} alt="" width={logo.width} height={logo.height} /></Link>
          ) : (
            <Link className="brand" href="/home" aria-label="CoachMetric home"><Logo size={26} /> <span>CoachMetric</span></Link>
          )}
          {wide ? (
            <button type="button" className="iconbtn sidetoggle" onClick={toggleMini} aria-label={mini ? 'Expand sidebar' : 'Collapse sidebar'} aria-keyshortcuts="[" data-tip={mini ? 'Expand  [' : undefined}>
              <Icon name="panel" size={18} />
            </button>
          ) : null}
        </div>
        <nav aria-label="Main" className="nav">
          {sections.map((s, i) => {
            const shut = closed.includes(s.title)
            const shown = s.tabs.filter((t) => !t.hide)
            const waiting = shown.reduce((n, t) => n + (t.badge ?? 0), 0)
            const id = `navsec-${i}`
            return (
              <div className={shut ? 'navsec shut' : 'navsec'} key={s.title}>
                <button type="button" className="navtitle" aria-expanded={!shut} aria-controls={id} onClick={() => fold(s.title)}>
                  <span>{s.title}</span>
                  {shut && waiting ? <span className="badge" aria-label={`${waiting} waiting`}>{count(waiting)}</span> : null}
                  <Icon name="chevronDown" size={14} />
                </button>
                <div className="navitems" id={id}>
                  {shown.map((t) => (
                    <Link key={t.href} href={t.href} className={t.mobile ? 'm' : undefined} aria-current={current(t) ? 'page' : undefined} data-tip={t.label}>
                      <Icon name={t.icon} size={18} />
                      <span className="lbl">{t.short ? <><span className="long">{t.label}</span><span className="short">{t.short}</span></> : t.label}</span>
                      {t.badge ? <span className="badge" aria-label={`${t.badge} waiting`}>{count(t.badge)}</span> : null}
                    </Link>
                  ))}
                </div>
              </div>
            )
          })}
          {wide && more.length ? (
            <button type="button" className="navmore" popoverTarget="cm-more" aria-expanded="false">
              <Icon name="more" size={20} /> More
              {more.some((t) => t.badge) ? <span className="badge" aria-hidden="true">{count(more.reduce((n, t) => n + (t.badge ?? 0), 0))}</span> : null}
            </button>
          ) : null}
        </nav>
        <div className="me">
          {wide ? (
            <button type="button" className="mebtn" popoverTarget="cm-account" aria-expanded="false" aria-haspopup="menu" aria-label={mini ? `${person}, account menu` : undefined} data-tip={mini ? person : undefined}>
              <span className="avatar sm" aria-hidden="true">{initials}</span>
              <span className="metext"><strong>{person}</strong><span title={role}>{title}</span></span>
              <Icon name="chevronDown" size={14} />
            </button>
          ) : (
            <>
              <span className="avatar sm" aria-hidden="true">{initials}</span>
              <span className="metext"><strong>{person}</strong><span title={role}>{title}</span></span>
              {footer}
            </>
          )}
        </div>
      </aside>

      {wide ? (
        <header className="topbar">
          {client && logo ? (
            <Link className="brand cobrand tb-co" href="/home" aria-label={`${title} home`}><img src={logo.src} alt="" width={logo.width} height={logo.height} /></Link>
          ) : <Link className="brand" href="/home" aria-label="CoachMetric home"><Logo size={24} /></Link>}
          {logo && !client ? <img className="tb-logo" src={logo.src} alt="" width={logo.width} height={logo.height} /> : null}
          <span className="tb-title">{title}</span>
          {client ? <span className="tb-fill" /> : (
            <button type="button" className="tsearch" onClick={openPalette} aria-keyshortcuts="Control+K Meta+K">
              <Icon name="search" size={15} /> <span>Search clients, pages and actions</span> <kbd aria-hidden="true">Ctrl K</kbd>
            </button>
          )}
          <div className="tb-acts">
            {client ? null : <button type="button" className="iconbtn tb-phone" onClick={openPalette} aria-label="Search"><Icon name="search" size={18} /></button>}
            {newItems.length ? (
              <>
                <button type="button" className="btn small tb-new" popoverTarget="cm-new" aria-expanded="false"><Icon name="plus" size={15} /> {newLabel}</button>
                <div id="cm-new" popover="auto" className="pop" aria-label={newLabel === 'New' ? 'Create' : newLabel}>
                  {newItems.map((n) => <Link key={n.href} className="mitem" href={n.href}><Icon name={n.icon} size={16} /> {n.label}</Link>)}
                </div>
              </>
            ) : null}
            {messages ? (
              <Link className="iconbtn tb-msg" href={messages.href} aria-current={under(messages.href) ? 'page' : undefined}>
                <Icon name="message" size={18} />{messages.unread ? <span className="badge" aria-hidden="true">{count(messages.unread)}</span> : null}
                <span className="sr">{messages.unread ? `Messages, ${messages.unread} new` : 'Messages'}</span>
              </Link>
            ) : null}
            {alerts && ws ? <NotificationBell ws={ws} unread={alerts.unread} href={alerts.href} /> : null}
            {client ? null : <button type="button" className="iconbtn tb-keys" onClick={() => setKeys(true)} aria-label="Keyboard shortcuts" aria-keyshortcuts="Shift+?"><Icon name="keyboard" size={18} /></button>}
            <button type="button" className="iconbtn tb-phone" popoverTarget="cm-account" aria-expanded="false"><span className="avatar sm" aria-hidden="true">{initials}</span><span className="sr">Account menu, {person}</span></button>
          </div>
        </header>
      ) : (
        <header className="mtop">
          {logo ? (
            <Link className="brand cobrand" href="/home" aria-label={`${title} home`}><img src={logo.src} alt="" width={logo.width} height={logo.height} /></Link>
          ) : (
            <Link className="brand" href="/home"><Logo size={26} /> <span>CoachMetric</span></Link>
          )}
          <span className="ws">{title}</span>
          {alerts ? (
            <Link className="bell" href={alerts.href} aria-label={alerts.unread ? `Alerts, ${alerts.unread} new` : 'Alerts'} aria-current={path === alerts.href ? 'page' : undefined}>
              <Icon name="bell" size={22} />{alerts.unread ? <span className="badge" aria-hidden="true">{count(alerts.unread)}</span> : null}
            </Link>
          ) : null}
          <details className="menu">
            <summary><span className="sr">Account</span><span className="avatar sm" aria-hidden="true">{initials}</span></summary>
            <div className="menupop">
              <strong>{person}</strong>
              <span className="muted small">{role}</span>
              {more.map((t) => (
                <Link key={t.href} className="menulink" href={t.href} aria-current={current(t) ? 'page' : undefined}>
                  <Icon name={t.icon} size={18} /> {t.label}{t.badge ? <span className="badge">{count(t.badge)}</span> : null}
                </Link>
              ))}
              {footer}
            </div>
          </details>
        </header>
      )}

      <main id="main" className="content">{children}</main>

      {wide ? (
        <>
          <div id="cm-more" popover="auto" className="pop sheet" aria-label="More pages">
            <div className="sheetgrab" aria-hidden="true" />
            {more.map((t) => (
              <Link key={t.href} className="mitem" href={t.href} aria-current={current(t) ? 'page' : undefined}>
                <Icon name={t.icon} size={18} /> {t.label}{t.badge ? <span className="badge">{count(t.badge)}</span> : null}
              </Link>
            ))}
          </div>
          <AccountMenu person={person} business={title} role={role} initials={initials} theme={theme} workspaces={workspaces}
            settingsHref={settings} helpHref={help} onShortcuts={client ? undefined : () => setKeys(true)} />
          {paletteLoaded && ws ? <CommandPalette ws={ws} open={palette} nonce={nonce} onClose={() => setPalette(false)} items={paletteItems} remote /> : null}
          <ShortcutsDialog open={keys} onClose={() => setKeys(false)} items={shortcuts} />
        </>
      ) : null}
      <Toaster />
    </div>
  )
}
