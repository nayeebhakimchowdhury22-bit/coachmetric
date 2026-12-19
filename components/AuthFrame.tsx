import Link from 'next/link'
import { Icon, Logo } from './Icon'
import { Photo } from './Photo'
import type { PhotoKey } from '@/lib/photos'

// Frame for the pages people see before they're inside the app: sign-in, invitation, set-up.
// Desktop: form on the left, a full-height photo on the right with one small example card on it.
// Phone: a short photo header, the form card overlapping it.
// The example card is an illustration with invented numbers, and says so.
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
        <PhotoPanel mood={mood} />
      </aside>
    </main>
  )
}

const TAG: Record<Mood, { h: string; p: string }> = {
  coach: { h: 'See every client at a glance', p: 'Check-ins, training and progress in one calm dashboard.' },
  client: { h: 'Your coach, in your pocket', p: 'Log your day in seconds, follow your plan, see your progress.' },
  setup: { h: 'Ready in under a minute', p: 'Create your workspace, invite clients, start coaching.' },
}

const SHOT: Record<Mood, PhotoKey> = { coach: 'authCoach', client: 'authClient', setup: 'authSetup' }

// Photo side of the sign-in pages: an AI-generated photo, the tagline, and one example card.
function PhotoPanel({ mood }: { mood: Mood }) {
  return (
    <div className={`authphoto ${mood}`}>
      <Photo k={SHOT[mood]} priority sizes="(min-width: 960px) 55vw, 100vw" position="50% 30%" />
      <div className="authshade" />
      <div className="authcopy">
        <span className="showbrand"><Logo size={26} id={`cm-logo-${mood}`} /> CoachMetric</span>
        <h2>{TAG[mood].h}</h2>
        <p>{TAG[mood].p}</p>
      </div>
      {mood === 'client' ? (
        <div className="lfloat af"><small>Days logged this week · Example</small><b>5/7</b><span className="ldots">{[1, 1, 0, 1, 1, 1, 0].map((d, i) => <i key={i} className={d ? 'on' : ''} />)}</span></div>
      ) : mood === 'setup' ? (
        <div className="lfloat af"><span className="tick"><Icon name="mail" size={16} /></span><span><b>Invitation sent</b><small>Expires in 7 days · Example</small></span></div>
      ) : (
        <div className="lfloat af"><span className="tick"><Icon name="check" size={16} /></span><span><b>New check-in</b><small>Ready to review · Example</small></span></div>
      )}
    </div>
  )
}
