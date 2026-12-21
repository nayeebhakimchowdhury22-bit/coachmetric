import Link from 'next/link'
import { Logo } from './Icon'
import { CONTACT, LEGAL, isDraft } from '@/lib/legal'
import '@/app/legal.css'

// Frame for the public Privacy notice and Terms. Readable by anyone, signed in or not.
// While the adviser's details are still placeholders the page says so at the top.
export function LegalPage({ title, current, children }: { title: string; current: 'privacy' | 'terms'; children: React.ReactNode }) {
  return (
    <main id="main" className="legal">
      <header className="legaltop">
        <Link className="brand" href="/"><Logo size={24} /> <span>CoachMetric</span></Link>
        <nav aria-label="Legal">
          <Link href="/privacy" aria-current={current === 'privacy' ? 'page' : undefined}>Privacy</Link>
          <Link href="/terms" aria-current={current === 'terms' ? 'page' : undefined}>Terms</Link>
        </nav>
      </header>
      <article className="legaldoc">
        {isDraft() ? (
          <p className="legaldraft" role="note">
            <strong>Draft for review.</strong> This page must be checked by CoachMetric’s legal adviser and the details in
            [square brackets] completed before paying customers rely on it.
          </p>
        ) : null}
        <h1>{title}</h1>
        <p className="muted small">Last updated: {LEGAL.updated}</p>
        {children}
      </article>
      <footer className="legalfoot small muted">
        <span>Questions? Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</span>
        <span><Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link></span>
      </footer>
    </main>
  )
}
