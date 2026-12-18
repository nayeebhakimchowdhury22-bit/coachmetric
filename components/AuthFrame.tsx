import Link from 'next/link'
import { Icon, Logo } from './Icon'

// Frame for the pages people see before they're inside the app: sign-in, invitation, set-up.
// Desktop: form on the left, an animated example of the app on the right.
// Phone: a short gradient header with the same example, the form card overlapping it.
// The example is an illustration with invented numbers, and says so.
export type Mood = 'coach' | 'client' | 'setup'

export function AuthFrame({ mood = 'coach', eyebrow, title, intro, children }: {
  mood?: Mood; eyebrow?: string; title: string; intro?: React.ReactNode; children: React.ReactNode
}) {
  return (
    <main id="main" className="auth">
      <section className="authform">
        <Link className="brand" href="/"><Logo /> <span>CoachMetric</span></Link>
        <div className="authbody">
          {eyebrow ? <p className="authkicker">{eyebrow}</p> : null}
          <h1>{title}</h1>
          {intro ? <div className="authintro">{intro}</div> : null}
          {children}
        </div>
        <p className="authfoot small"><Icon name="shield" size={16} /> Invite-only pilot. Data stored in the EU.</p>
      </section>
      <aside className="authart" aria-hidden="true">
        <Showcase mood={mood} />
      </aside>
    </main>
  )
}

const TAG: Record<Mood, { h: string; p: string }> = {
  coach: { h: 'See every client at a glance', p: 'Check-ins, training and progress in one calm dashboard.' },
  client: { h: 'Your coach, in your pocket', p: 'Log your day in seconds, follow your plan, see your progress.' },
  setup: { h: 'Ready in under a minute', p: 'Create your workspace, invite clients, start coaching.' },
}

// Decorative app preview. Pure SVG and CSS, no data, no scripts.
export function Showcase({ mood }: { mood: Mood }) {
  return (
    <div className={`show ${mood}`}>
      <div className="orb a" /><div className="orb b" /><div className="grid-bg" />
      <div className="showtext">
        <span className="showbrand"><Logo size={26} id={`cm-logo-${mood}`} /> CoachMetric</span>
        <h2>{TAG[mood].h}</h2>
        <p>{TAG[mood].p}</p>
      </div>
      <div className="stage">
        <div className="glass main">
          <div className="glasshead"><span>{mood === 'client' ? 'Your progress' : 'Client adherence'}</span><span className="tag">Example</span></div>
          <svg viewBox="0 0 300 120" className="showchart" preserveAspectRatio="none">
            {[20, 50, 80, 110].map((y) => <line key={y} x1="0" x2="300" y1={y} y2={y} />)}
            <path className="area" d="M0 82 C40 70 70 88 110 60 S190 40 230 34 S280 22 300 18 L300 120 L0 120Z" />
            <path className="l1" d="M0 82 C40 70 70 88 110 60 S190 40 230 34 S280 22 300 18" />
            <path className="l2" d="M0 96 C50 90 80 98 120 80 S200 66 240 58 S285 52 300 48" />
          </svg>
        </div>
        {mood === 'client' ? (
          <>
            <div className="glass f1">
              <div className="ringwrap">
                <svg viewBox="0 0 44 44" className="ringsvg"><circle cx="22" cy="22" r="18" className="track" /><circle cx="22" cy="22" r="18" className="fill" pathLength={100} /></svg>
                <span><b>5/7</b><small>days logged</small></span>
              </div>
            </div>
            <div className="glass f2 toast"><span className="tick"><Icon name="check" size={16} /></span><span><b>Workout saved</b><small>Upper body A</small></span></div>
            <div className="glass f3 bars">
              <small>Steps this week</small>
              <div className="minibars">{[55, 72, 40, 86, 64, 92, 30].map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${i * 0.07}s` }} />)}</div>
            </div>
          </>
        ) : mood === 'setup' ? (
          <>
            <div className="glass f1 steps">
              {['Create workspace', 'Invite your first client', 'Publish a programme'].map((s, i) => (
                <span key={s} className={i === 0 ? 'on' : ''}><i>{i + 1}</i>{s}</span>
              ))}
            </div>
            <div className="glass f2 toast"><span className="tick"><Icon name="mail" size={16} /></span><span><b>Invitation sent</b><small>Expires in 7 days</small></span></div>
          </>
        ) : (
          <>
            <div className="glass f1 kpimini"><small>Check-in rate</small><b>92%</b><span className="up">▲ 6 pts</span></div>
            <div className="glass f2 toast"><span className="tick"><Icon name="check" size={16} /></span><span><b>New check-in</b><small>Ready to review</small></span></div>
            <div className="glass f3 kpimini"><small>Workouts this week</small><b>38</b><span className="up">▲ 4</span></div>
          </>
        )}
      </div>
    </div>
  )
}
