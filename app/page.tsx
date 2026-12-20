import Link from 'next/link'
import { Icon, Logo, type IconName } from '@/components/Icon'
import { Photo } from '@/components/Photo'
import type { PhotoKey } from '@/lib/photos'
import { WeekLoop } from '@/components/WeekLoop'
import { Effects, BackToTop } from '@/components/Effects'
import { NavMenu } from '@/components/NavMenu'
import { AppTour } from '@/components/AppTour'
import { Pricing, CONTACT } from '@/components/Pricing'
import './tour.css'

// Public landing page. Only features that exist today are described here.
// Photos are AI-generated stock made for CoachMetric; the small app cards on them are labelled examples.
const STYLES: { k: PhotoKey; h: string; p: string }[] = [
  { k: 'strength', h: 'Strength', p: 'Programmes with sets, reps, load and rest.' },
  { k: 'endurance', h: 'Conditioning', p: 'Sessions on a calendar, logged from the phone.' },
  { k: 'mobility', h: 'Movement', p: 'Warm-ups, mobility work and recovery days.' },
  { k: 'habits', h: 'Lifestyle', p: 'Daily habits, steps and sleep, tracked weekly.' },
]

const ROWS: { id: string; k: PhotoKey; eyebrow: string; h: string; p: string; points: string[]; card: React.ReactNode }[] = [
  {
    id: 'checkins', k: 'checkins', eyebrow: 'Weekly check-ins', h: 'Every client’s week, ready when you are.',
    p: 'Clients answer your check-in in about a minute. You get one queue, the whole week beside it, and a reply that goes straight back.',
    points: ['Your own questions, versioned', 'Overdue and waiting at a glance', 'Skip requests handled in one tap'],
    card: <div className="lfloat lf-a"><span className="tick"><Icon name="check" size={16} /></span><span><b>New check-in</b><small>Week of 8 Dec · Example</small></span></div>,
  },
  {
    id: 'programmes', k: 'together', eyebrow: 'Training programmes', h: 'Build it once. Assign it to anyone.',
    p: 'Sessions, exercises and prescriptions in one builder. Publish a new version without losing what clients already logged.',
    points: ['Exercise library with your own cues', 'Planned sessions on a shared calendar', 'Swaps and resume where they left off'],
    card: <div className="lfloat lf-b"><small>Upper body A · Example</small><b>4 exercises · 45 min</b><span className="lmeter"><i style={{ width: '62%' }} /></span></div>,
  },
  {
    id: 'progress', k: 'progress', eyebrow: 'Progress you can trust', h: 'Trends that tell the truth.',
    p: 'Weekly averages that never count a missing day as zero, phases you can compare, and a printable report for every client.',
    points: ['Weight, steps, sleep, energy, hunger', 'Habits with streaks and gentle locks', 'Flags when a client goes quiet'],
    card: <div className="lfloat lf-c"><small>Check-in rate · Example</small><b>92%</b><span className="up">▲ 6 pts</span></div>,
  },
]

const FEATS: { icon: IconName; h: string; p: string }[] = [
  { icon: 'mail', h: 'Invite in seconds', p: 'Send an email invitation. They join from their phone in a couple of minutes.' },
  { icon: 'bell', h: 'Alerts that matter', p: 'New check-ins, skip requests and quiet clients, in one place.' },
  { icon: 'megaphone', h: 'Noticeboard', p: 'Updates, guides, events and polls for every client or a few.' },
  { icon: 'shield', h: 'Private by design', p: 'Invite-only sign-in, two-step login for coaches, data stored in the EU.' },
]

// Written for CoachMetric. Answers describe only what the app does today.
const FAQS: [string, string][] = [
  ['What is CoachMetric?', 'One place to run online coaching: weekly check-ins, training programmes, habits, progress and messages, with an app your clients use on their phone. It replaces the mix of spreadsheets, forms and chat apps most coaches juggle.'],
  ['Is there really a free plan?', 'Yes. Starter is free for up to 5 active clients, with every feature switched on. It stays free for as long as you stay at 5 or fewer.'],
  ['What happens when I reach my client limit?', 'Move up a plan whenever you need more places. Your clients, programmes and history all come with you, and nothing needs setting up again.'],
  ['Do my clients pay anything?', 'No. Clients use CoachMetric free as part of your plan. You keep charging them for your coaching however you do now.'],
  ['Do clients need to download an app?', 'No app store needed. CoachMetric runs in the browser on any phone, and clients can add it to their Home Screen so it opens like an app.'],
  ['Can it look like my own brand?', 'Yes. Add your business name, colours and logo, and they appear on your clients’ app and on the invitation emails they get from you.'],
  ['Can I bring my current clients across?', 'Yes. Send each client an email invitation and they join from their phone in a couple of minutes. Their check-in history starts from the day they join.'],
  ['Does it work with wearables?', 'Clients can connect a WHOOP and choose what to share with you, such as sleep, recovery and steps. More devices are on the way.'],
  ['Where is my data kept?', 'In the EU, in Ireland. Every coach’s workspace is kept apart, clients only ever see their own records, and coaches sign in with a second step for extra security.'],
  ['Can I leave whenever I want?', 'Yes. There is no contract. You can export each client’s data before you go and ask us to delete your workspace.'],
  ['Can I coach under-18s?', 'Not at the moment. CoachMetric is for coaching adults only.'],
  ['Is CoachMetric medical advice?', 'No. It is a coaching tool. It doesn’t diagnose anything or give medical advice, and wearable prompts are conversation starters, not health warnings.'],
]

export default function Landing() {
  return (
    <main id="main" className="landing lp">
      <header className="lnavwrap">
        <nav className="lnav" aria-label="Site">
          <Link className="brand" href="/"><Logo /> <span>CoachMetric</span></Link>
          <span className="lnavlinks">
            <NavMenu label="Features" items={ROWS.map((r) => ({ href: `#${r.id}`, title: r.eyebrow, text: r.h }))
              .concat([{ href: '#more', title: 'And the rest', text: 'Invites, alerts, noticeboard, privacy' }])} />
            <a href="#tour">Tour</a>
            <a href="#loop">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQs</a>
          </span>
          <Link className="lsignin" href="/sign-in">Sign in</Link>
          <Link className="btn small" href="/start" data-magnetic>Join now</Link>
        </nav>
      </header>

      <section className="lphero">
        <div className="rise lcopy">
          <p className="lpkick"><span className="dot" aria-hidden="true" /> Free for up to 5 clients</p>
          <h1>Coach more clients. <span>Keep every one on track.</span></h1>
          <p className="lead">Check-ins, training, habits and progress for online coaches and their clients. One app, made for the phone in their pocket.</p>
          <div className="row lpcta">
            <Link className="btn lg" href="/start" data-magnetic>Join now <Icon name="chevron" size={18} /></Link>
            <a className="btn lg secondary" href="#loop" data-magnetic>See how it works</a>
          </div>
          <ul className="lpticks">
            <li><Icon name="check" size={16} /> Built for phones first</li>
            <li><Icon name="check" size={16} /> Your brand on the client app</li>
            <li><Icon name="check" size={16} /> Data stored in the EU</li>
          </ul>
        </div>
        <div className="lpart">
          <div className="lpframe" data-tilt="5"><Photo k="heroCoach" priority sizes="(min-width: 960px) 50vw, 100vw" position="60% 40%" /></div>
          <div className="lfloat lf-1" aria-hidden="true"><span className="tick"><Icon name="check" size={16} /></span><span><b>Check-in reviewed</b><small>Reply sent · Example</small></span></div>
          <div className="lfloat lf-2" aria-hidden="true"><small>Days logged this week</small><b>6/7</b><span className="ldots">{[1, 1, 1, 0, 1, 1, 1].map((d, i) => <i key={i} className={d ? 'on' : ''} />)}</span></div>
        </div>
      </section>

      <section className="lwrap lpstyles" id="styles" data-reveal aria-labelledby="styles-h">
        <p className="eyebrow2 dark">Who it’s for</p>
        <h2 id="styles-h" className="display">However you coach, it fits.</h2>
        <div className="lptiles">
          {STYLES.map((s) => (
            <div key={s.h} className="lptile" data-tilt="7" data-spotlight data-reveal>
              <Photo k={s.k} sizes="(min-width: 960px) 25vw, 50vw" />
              <div className="lptilet"><h3>{s.h}</h3><p>{s.p}</p></div>
            </div>
          ))}
        </div>
      </section>

      <section className="lwrap lprows" id="features" aria-label="Features">
        {ROWS.map((r, i) => (
          <article key={r.h} id={r.id} className={`lprow${i % 2 ? ' flip' : ''}`} data-reveal>
            <div className="lprowart" aria-hidden="true">
              <div className="lpframe sq" data-tilt="4"><Photo k={r.k} sizes="(min-width: 960px) 45vw, 100vw" /></div>
              {r.card}
            </div>
            <div className="lprowtext">
              <p className="eyebrow2 dark">{r.eyebrow}</p>
              <h2 className="display">{r.h}</h2>
              <p className="lsub">{r.p}</p>
              <ul className="lpticks col">{r.points.map((x) => <li key={x}><Icon name="check" size={16} /> {x}</li>)}</ul>
            </div>
          </article>
        ))}
      </section>

      <section className="lwrap ltour" id="tour" aria-labelledby="tour-h" data-reveal>
        <p className="eyebrow2 dark">Take the tour</p>
        <h2 id="tour-h" className="display">See inside before you sign up.</h2>
        <p className="lsub">Real screens from CoachMetric, filled with made-up clients. Choose a stop, or let the tour run.</p>
        <AppTour />
      </section>

      <section className="lband" id="loop" aria-labelledby="loop-h">
        <div className="lwrap" data-reveal>
          <p className="eyebrow2">The weekly loop</p>
          <h2 id="loop-h" className="display">Their week comes to you.<br /><span>Your feedback goes straight back.</span></h2>
          <p className="lsub">The same simple rhythm for every client, every week. Here's what it looks like.</p>
          <WeekLoop />
        </div>
      </section>

      <section className="lwrap lfeats" id="more" aria-labelledby="feat-h" data-reveal>
        <p className="eyebrow2 dark">And the rest</p>
        <h2 id="feat-h" className="display">Less spreadsheet. More coaching.</h2>
        <div className="feats four">
          {FEATS.map((f) => (
            <div key={f.h} className="card feat" data-spotlight data-tilt="5">
              <span className="chip"><Icon name={f.icon} /></span>
              <h3>{f.h}</h3>
              <p>{f.p}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="lwrap lprice" id="pricing" aria-labelledby="price-h" data-reveal>
        <p className="eyebrow2 dark">Pricing</p>
        <h2 id="price-h" className="display">Start free. Pay as your roster grows.</h2>
        <p className="lsub">Every plan has every feature. The only difference is how many clients you can coach. Your clients never pay a penny.</p>
        <Pricing />
        <p className="small muted pnote">Prices in pounds sterling, billed monthly. Everyone starts free on Starter, with no card needed.</p>
      </section>

      <section className="lwrap lfaq" id="faq" aria-labelledby="faq-h">
        <div className="lfaqhead" data-reveal>
          <p className="eyebrow2 dark">FAQs</p>
          <h2 id="faq-h" className="display">Questions coaches ask us.</h2>
          <p className="lsub">Can’t see yours? Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a> and the founder will reply.</p>
        </div>
        <div className="faqlist" data-reveal>
          {FAQS.map(([q, a]) => (
            <details key={q} name="faq" className="faq">
              <summary>{q}<span className="faqicon" aria-hidden="true" /></summary>
              <div className="faqa"><p>{a}</p></div>
            </details>
          ))}
        </div>
      </section>

      <section className="lwrap">
        <div className="lpcta2" data-reveal data-spotlight>
          <Photo k="group" sizes="(min-width: 1200px) 1160px, 100vw" position="50% 35%" />
          <div className="lpcta2t">
            <h2 className="display">Ready when you are.</h2>
            <p>Create your account in a minute. Free for up to 5 clients, with every feature.</p>
            <Link className="btn lg light" href="/start" data-magnetic>Join now <Icon name="chevron" size={18} /></Link>
          </div>
        </div>
      </section>

      <footer className="lfoot lwrap">
        <span className="brand"><Logo size={24} id="cm-logo-foot" /> CoachMetric</span>
        <span className="small muted">Free for up to 5 clients.</span>
      </footer>
      <BackToTop />
      <Effects scope="landing" />
    </main>
  )
}
