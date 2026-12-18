import Link from 'next/link'
import { Icon, Logo, type IconName } from '@/components/Icon'
import { Showcase } from '@/components/AuthFrame'
import { WeekLoop } from '@/components/WeekLoop'

// Public landing page. Only features that exist today are described here.
const FEATS: { icon: IconName; tone: string; h: string; p: string }[] = [
  { icon: 'check', tone: 'var(--t-blue)', h: 'Weekly check-ins', p: 'Tap-to-answer questions your clients finish in a minute, reviewed in one queue.' },
  { icon: 'dumbbell', tone: 'var(--t-amber)', h: 'Training programmes', p: 'Build once, assign to anyone, publish new versions without losing history.' },
  { icon: 'chart', tone: 'var(--t-violet)', h: 'Progress you can trust', p: 'Weekly averages that never count a missing day as zero, and a printable report.' },
  { icon: 'mail', tone: 'var(--t-teal)', h: 'Invite in seconds', p: 'Send an email invitation. They join from their phone in a couple of minutes.' },
  { icon: 'shield', tone: 'var(--t-rose)', h: 'Private by design', p: 'Invite-only sign-in, two-step login for coaches, data stored in the EU.' },
  { icon: 'activity', tone: 'var(--em)', h: 'Built for phones', p: 'Every screen is designed for a thumb first, then scales up to your desk.' },
]

export default function Landing() {
  return (
    <main id="main" className="landing">
      <header className="lnavwrap">
        <nav className="lnav" aria-label="Site">
          <Link className="brand" href="/"><Logo /> <span>CoachMetric</span></Link>
          <span className="lnavlinks">
            <a href="#loop">How it works</a>
            <a href="#features">Features</a>
          </span>
          <Link className="btn small" href="/sign-in">Sign in</Link>
        </nav>
      </header>

      <section className="lhero">
        <div className="mesh" aria-hidden="true" />
        <div className="rise lcopy">
          <p className="authkicker">Private pilot · invitation only</p>
          <h1>Coach more clients, <em>with less admin.</em></h1>
          <p className="lead">Check-ins, training and progress for online coaches and their clients. One calm app, made for the phone in their pocket.</p>
          <div className="row" style={{ marginTop: 24 }}>
            <Link className="btn lg" href="/sign-in">Sign in <Icon name="chevron" size={18} /></Link>
            <a className="btn lg secondary" href="#loop">See how it works</a>
          </div>
          <p className="small muted" style={{ marginTop: 14 }}>Clients join from their coach's invitation.</p>
        </div>
        <div className="lart" aria-hidden="true"><Showcase mood="coach" /></div>
      </section>

      <section className="lband" id="loop" aria-labelledby="loop-h">
        <div className="lwrap">
          <p className="eyebrow2">The weekly loop</p>
          <h2 id="loop-h" className="display">Their week comes to you.<br /><span>Your feedback goes straight back.</span></h2>
          <p className="lsub">The same simple rhythm for every client, every week. Here's what it looks like.</p>
          <WeekLoop />
        </div>
      </section>

      <section className="lwrap lfeats" id="features" aria-labelledby="feat-h">
        <p className="eyebrow2 dark">Everything in one place</p>
        <h2 id="feat-h" className="display">Less spreadsheet. More coaching.</h2>
        <div className="feats">
          {FEATS.map((f) => (
            <div key={f.h} className="card feat">
              <span className="chip" style={{ color: f.tone }}><Icon name={f.icon} /></span>
              <h3>{f.h}</h3>
              <p>{f.p}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="lwrap">
        <div className="lcta">
          <div className="mesh" aria-hidden="true" />
          <h2 className="display">Already invited?</h2>
          <p>Sign in with your email. We'll send you a one-time code.</p>
          <Link className="btn lg light" href="/sign-in">Sign in <Icon name="chevron" size={18} /></Link>
        </div>
      </section>

      <footer className="lfoot lwrap">
        <span className="brand"><Logo size={24} id="cm-logo-foot" /> CoachMetric</span>
        <span className="small muted">Private pilot. Invitation only.</span>
      </footer>
    </main>
  )
}
