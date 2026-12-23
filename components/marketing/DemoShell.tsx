import type { ReactNode } from 'react'
import Link from 'next/link'
import { Logo } from '@/components/Icon'
import { CONTACT, LEGAL } from '@/lib/legal'
import { display } from './font'
import '@/app/site.css'
import '@/app/demo/demo.css'

// The website's bar and footer around the demo pages, without the landing page's section links.
export function DemoShell({ children }: { children: ReactNode }) {
  return (
    <main id="main" className={`landing mk dm ${display.variable}`}>
      <header className="mk-top"><nav className="mk-nav" aria-label="Site">
        <Link className="mk-brand" href="/?home"><Logo size={28} /> <span>CoachMetric</span></Link>
        <Link className="mk-signin" href="/sign-in">Sign in</Link>
        <Link className="mk-btn small" href="/start">Get started</Link>
      </nav></header>
      <div className="mk-wrap dm-body">{children}</div>
      <footer className="mk-foot"><div className="mk-wrap">
        <nav aria-label="Footer"><Link href="/?home">Home</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><a href={`mailto:${CONTACT}`}>Contact</a></nav>
        <small>© 2026 {LEGAL.entity}, trading as CoachMetric. Company number {LEGAL.company}.</small>
      </div></footer>
    </main>
  )
}
