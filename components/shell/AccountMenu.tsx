'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Icon } from '../Icon'
import { useAnchored } from './popover'
import type { ShellLogo } from '@/lib/app/logo-check'
import { signOut } from '@/app/actions/auth'

export type Theme = 'system' | 'light' | 'dark'
export type WorkspaceLink = { id: string; name: string; href: string; current: boolean }

export function setThemeNow(t: Theme) {
  const secure = location.protocol === 'https:' ? '; secure' : ''
  document.cookie = `cm-theme=${t}; path=/; max-age=31536000; samesite=lax${secure}`
  const html = document.documentElement
  if (t === 'system') { html.style.removeProperty('color-scheme'); delete html.dataset.theme }
  else { html.style.colorScheme = t; html.dataset.theme = t }
}

// The account menu: who is signed in, other workspaces (only when there are any), theme, shortcuts,
// settings and sign out. One popover, opened from the sidebar or the phone's top bar.
export function AccountMenu({ logo, person, business, role, initials, theme, workspaces, settingsHref, helpHref, onShortcuts }: {
  // Client portal on phones: the coach's logo lives here, as the page header has no room for it.
  logo?: ShellLogo
  person: string; business: string; role: string; initials: string; theme: Theme
  workspaces: WorkspaceLink[]; settingsHref?: string; helpHref?: string; onShortcuts?: () => void
}) {
  const [cur, setCur] = useState<Theme>(theme)
  useAnchored('cm-account', { align: 'start', side: 'above' })
  const pick = (t: Theme) => { setThemeNow(t); setCur(t) }
  const close = () => document.getElementById('cm-account')?.hidePopover()
  return (
    <div id="cm-account" popover="auto" className="pop sheet" aria-label="Account">
      <div className="sheetgrab" aria-hidden="true" />
      {logo ? <img className="acctlogo ph-only" src={logo.src} alt="" width={logo.width} height={logo.height} /> : null}
      <div className="accthead">
        <span className="avatar" aria-hidden="true">{initials}</span>
        <span><strong>{person}</strong><small>{business} · {role}</small></span>
      </div>
      {workspaces.length > 1 ? (
        <>
          <div className="popsep" />
          <div className="poplabel">Switch workspace</div>
          {workspaces.map((w) => (
            <Link key={w.id} className="mitem" href={w.href} aria-current={w.current ? 'true' : undefined} onClick={close}>
              <Icon name={w.current ? 'checkCircle' : 'home'} size={16} /> {w.name}
            </Link>
          ))}
        </>
      ) : null}
      <div className="popsep" />
      <div className="poplabel" id="cm-theme-l">Appearance</div>
      <div className="seg" role="group" aria-labelledby="cm-theme-l">
        {(['system', 'light', 'dark'] as const).map((t) => (
          <button key={t} type="button" aria-pressed={cur === t} onClick={() => pick(t)}>{t === 'system' ? 'Device' : t === 'light' ? 'Light' : 'Dark'}</button>
        ))}
      </div>
      {onShortcuts ? <button type="button" className="mitem" onClick={() => { close(); onShortcuts() }}><Icon name="keyboard" size={16} /> Keyboard shortcuts <kbd>?</kbd></button> : null}
      {settingsHref ? <Link className="mitem" href={settingsHref} onClick={close}><Icon name="settings" size={16} /> Settings</Link> : null}
      {helpHref ? <Link className="mitem" href={helpHref} onClick={close}><Icon name="help" size={16} /> Help</Link> : null}
      <div className="popsep" />
      <form action={signOut}><button type="submit" className="mitem"><Icon name="logout" size={16} /> Sign out</button></form>
    </div>
  )
}
