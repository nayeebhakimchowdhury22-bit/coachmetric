'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import type { Tab } from './tabs'

// Shared frame: a small header and the mobile bottom bar. Purely navigation; no data.
export function Shell({ title, tabs, children }: { title: string; tabs: Tab[]; children: React.ReactNode }) {
  const path = usePathname()
  const current = (t: Tab) => (t.exact ? path === t.href : path === t.href || path.startsWith(t.href + '/'))
  return (
    <>
      <div className="shell">
        <header className="top">
          <Link className="brand" href="/home">CoachMetric</Link>
          <span className="ws">{title}</span>
        </header>
        <main id="main" style={{ padding: 0, maxWidth: 'none' }}>{children}</main>
      </div>
      <div className="bottom">
        <nav aria-label="Main">
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} aria-current={current(t) ? 'page' : undefined}>{t.label}</Link>
          ))}
        </nav>
      </div>
    </>
  )
}
