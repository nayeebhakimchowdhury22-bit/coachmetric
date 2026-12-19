'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

// Tabs across the Settings area. Billing, data requests and list import are admin jobs, so they live
// here rather than in the main sidebar.
export function SettingsNav({ ws, requests, imports }: { ws: string; requests: number; imports: boolean }) {
  const path = usePathname()
  const tabs = [
    { href: `/coach/${ws}/settings`, label: 'General' },
    { href: `/coach/${ws}/billing`, label: 'Billing' },
    { href: `/coach/${ws}/requests`, label: 'Data requests', badge: requests },
    ...(imports ? [{ href: `/coach/${ws}/import`, label: 'Import a list' }] : []),
  ]
  return (
    <nav className="subnav" aria-label="Settings sections">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={path === t.href || path.startsWith(t.href + '/') ? 'page' : undefined}>
          {t.label}{t.badge ? <span className="badge" aria-label={`${t.badge} open`}>{t.badge}</span> : null}
        </Link>
      ))}
    </nav>
  )
}
