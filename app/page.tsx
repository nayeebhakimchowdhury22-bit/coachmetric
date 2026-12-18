import Link from 'next/link'
import { Icon, Logo, type IconName } from '@/components/Icon'
import { Showcase } from '@/components/AuthFrame'

// Only features that exist today are described here.
const FEATS: { icon: IconName; tone: string; h: string; p: string }[] = [
  { icon: 'check', tone: 'var(--t-blue)', h: 'Weekly check-ins', p: 'Clients answer a short check-in. You review it and send feedback from ready-made templates.' },
  { icon: 'dumbbell', tone: 'var(--t-amber)', h: 'Training programmes', p: 'Build a programme once, assign it, and see every workout your clients log, even offline.' },
  { icon: 'chart', tone: 'var(--t-violet)', h: 'Progress at a glance', p: 'Steps, sleep, energy and optional body weight, with weekly averages and a printable report.' },
]

export default function Landing() {
  return (
    <main id="main" className="landing">
      <nav className="lnav" aria-label="Site">
        <Link className="brand" href="/"><Logo /> <span>CoachMetric</span></Link>
        <Link className="btn small" href="/sign-in">Sign in</Link>
      </nav>
      <section className="lhero">
        <div className="rise">
          <p className="authkicker">Private pilot · invitation only</p>
          <h1>Coach more clients, <em>with less admin.</em></h1>
          <p className="lead">Check-ins, training and progress for online coaches and their clients, in one calm app that works beautifully on a phone.</p>
          <div className="row" style={{ marginTop: 20 }}>
            <Link className="btn" href="/sign-in">Sign in <Icon name="chevron" size={18} /></Link>
            <span className="small muted">Clients join from their coach's invitation.</span>
          </div>
        </div>
        <div className="lart" aria-hidden="true"><Showcase mood="coach" /></div>
      </section>
      <section className="feats" aria-label="What it does">
        {FEATS.map((f) => (
          <div key={f.h} className="card feat">
            <span className="chip" style={{ color: f.tone }}><Icon name={f.icon} /></span>
            <h3>{f.h}</h3>
            <p>{f.p}</p>
          </div>
        ))}
      </section>
    </main>
  )
}
