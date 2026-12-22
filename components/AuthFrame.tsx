import Link from 'next/link'
import { Icon, Logo } from './Icon'

// Frame for the pages people see before they're inside the app: sign-in, invitation, set-up.
// One centred column on every screen: the brand, the form and a line about where data is kept.
// `mood` and `eyebrow` are kept for callers but no longer change the look.
export type Mood = 'coach' | 'client' | 'setup'

export function AuthFrame({ title, intro, children }: {
  mood?: Mood; eyebrow?: string; title: string; intro?: React.ReactNode; children: React.ReactNode
}) {
  return (
    <main id="main" className="auth">
      <section className="authform">
        {/* ?home: show the homepage even to someone signed in, who would otherwise be sent straight back here (see proxy.ts). */}
        <Link className="brand" href="/?home" aria-label="CoachMetric homepage"><Logo /> <span>CoachMetric</span></Link>
        <div className="authbody">
          <h1>{title}</h1>
          {intro ? <div className="authintro">{intro}</div> : null}
          {children}
        </div>
        <p className="authfoot"><Icon name="shield" size={14} /> Data stored in the EU.
          <span className="authlegal"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></span></p>
      </section>
    </main>
  )
}
