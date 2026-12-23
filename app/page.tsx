import type { Metadata } from 'next'
import Link from 'next/link'
import { Archivo } from 'next/font/google'
import { Logo } from '@/components/Icon'
import { Effects, BackToTop } from '@/components/Effects'
import { NavMenu } from '@/components/NavMenu'
import { Pricing } from '@/components/Pricing'
import { Enlarge } from '@/components/marketing/Enlarge'
import { HeroStage } from '@/components/marketing/HeroStage'
import { MobileMenu } from '@/components/marketing/MobileMenu'
import { ProductTour } from '@/components/marketing/ProductTour'
import { TOUR_STOPS } from '@/components/marketing/tour-stops'
import { ClientJourney } from '@/components/marketing/ClientJourney'
import { Shot, markOf, type ShotName } from '@/components/marketing/Shot'
import { CONTACT, LEGAL } from '@/lib/legal'
import './site.css'

// The public website. Two rules: every picture is a real screen captured from the current app
// (scripts/marketing/README.md), and only what the app does today is described.
// Archivo is the website's headline face only; the app itself stays on Inter.
const display = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-display', display: 'swap' })

const TITLE = 'CoachMetric: online coaching software for personal trainers'
const DESCRIPTION = 'Manage clients, programmes, nutrition, check-ins and progress in one place, with an app your clients use on their phone. Free for your first 5 clients.'
export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(process.env.APP_ORIGIN ?? 'http://localhost:3000'),
    title: TITLE, description: DESCRIPTION, alternates: { canonical: '/' },
    openGraph: { type: 'website', siteName: 'CoachMetric', locale: 'en_GB', url: '/', title: TITLE, description: DESCRIPTION,
      images: [{ url: '/photos/site/coachmetric-og.jpg', width: 1200, height: 630, alt: 'CoachMetric: the coach’s Today page beside the client’s phone app' }] },
    twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/photos/site/coachmetric-og.jpg'] },
  }
}

const NAV = [
  { href: '#tour', label: 'Product' }, { href: '#coaches', label: 'For coaches' }, { href: '#clients', label: 'Client experience' },
  { href: '#insights', label: 'Insights' }, { href: '#pricing', label: 'Pricing' }, { href: '#faq', label: 'FAQs' },
]

// Where coaches tend to keep things today, and the part of a client's record that takes over.
const SCATTERED: [string, string][] = [
  ['A spreadsheet', 'Programmes and weigh-ins'],
  ['An online form', 'Weekly check-ins'],
  ['A chat app', 'Questions, at all hours'],
  ['Your camera roll', 'Progress photos'],
  ['A PDF', 'The meal plan'],
  ['A watch app', 'Sleep, steps and recovery'],
]

const COACH: { shot: ShotName; narrow?: ShotName; h: string; p: string; alt: string }[] = [
  { shot: 'coach-attention', narrow: 'pocket-attention', h: 'Start with the people who need you', p: 'Today puts waiting check-ins, unfinished replies, skip requests and clients who have gone quiet in one list, with the reason beside each name.',
    alt: 'Needs your attention list: clients with check-ins waiting, overdue ones first' },
  { shot: 'coach-what-changed', narrow: 'pocket-what-changed', h: 'Read what changed, then the detail', p: 'Each review opens with the week’s average weight against the phase you planned, and only the answers that moved since last time.',
    alt: 'What changed panel: body weight, the planned rate of gain and the answers that differ from last week' },
  { shot: 'coach-composer', h: 'Reply in your own words, faster', p: 'Pick from lines you use often, write a personal message, set an action for the week, or record a short video. Then move straight on to the next client.',
    alt: 'Personal message to a client, written in the reply panel' },
  { shot: 'coach-weekly-plan', narrow: 'pocket-weekly-plan', h: 'Set up the week ahead', p: 'Choose the days and times for each session. Your client sees them on their phone, and you see them on your calendar as done or not logged.',
    alt: 'Weekly plan with a day and time for each training session' },
]

// Answers describe only what the app does today.
const FAQS: [string, string][] = [
  ['Is there really a free plan?', 'Yes. Starter is free for up to 5 active clients, with every feature switched on and no card needed. It stays free for as long as you stay at 5 or fewer.'],
  ['What happens when I reach my client limit?', 'Move up a plan when you need more places. Your clients, programmes and history all stay where they are, and nothing needs setting up again.'],
  ['Do my clients pay anything?', 'No. Clients use CoachMetric free as part of your plan. You keep charging them for your coaching however you do now.'],
  ['Do clients need to download an app?', 'There’s nothing to install from an app store. CoachMetric runs in the browser on any recent phone, and clients can add it to their Home Screen so it opens like an app.'],
  ['Can I bring my current clients across?', 'Yes. Send each client an email invitation and they join from their phone in a couple of minutes. Their check-in history starts from the day they join.'],
  ['Can it carry my own brand?', 'Yes. Add your business name, colours and logo. They appear in your clients’ app and, alongside the CoachMetric logo, on the invitation emails they get from you.'],
  ['Which wearables does it work with?', 'WHOOP, today. Clients connect their own account and choose what to share with you. Other devices aren’t available yet.'],
  ['Does CoachMetric use AI to coach my clients?', 'No. The weekly summaries and flags are worked out by fixed rules from each client’s own records, and only you see them. Nothing is sent to a client, and no programme changes, unless you do it.'],
  ['Can I leave whenever I want?', 'Yes. There is no contract. You can export each client’s data before you go and ask us to delete your workspace.'],
  ['Can I coach under-18s?', 'Not at the moment. CoachMetric is for coaching adults only.'],
  ['Is CoachMetric medical advice?', 'No. It is a coaching tool. It doesn’t diagnose anything or give medical advice, and wearable prompts are conversation starters, not health warnings.'],
]

const LD = {
  '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'CoachMetric', applicationCategory: 'BusinessApplication', operatingSystem: 'Web',
  description: DESCRIPTION, offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP', description: 'Free for up to 5 active clients' },
  publisher: { '@type': 'Organization', name: 'CoachMetric', legalName: LEGAL.entity, email: CONTACT },
}

export default function Landing() {
  const tabs = markOf('coach-client-profile', 'tabs')!
  return (
    <main id="main" className={`landing mk ${display.variable}`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(LD) }} />
      <a className="mk-skip" href="#content">Skip to content</a>
      <header className="mk-top">
        <nav className="mk-nav" aria-label="Site">
          <Link className="mk-brand" href="/"><Logo size={28} /> <span>CoachMetric</span></Link>
          <div className="mk-links">
            <NavMenu label="Product" items={TOUR_STOPS.map((s) => ({ href: `#tour-${s.key}`, title: s.tab, text: s.h }))} />
            {NAV.slice(1).map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
          </div>
          <Link className="mk-signin" href="/sign-in">Sign in</Link>
          <Link className="mk-btn small" href="/start">Get started</Link>
          <MobileMenu links={NAV} />
        </nav>
      </header>

      <div id="content" tabIndex={-1}>
        <section className="mk-hero" aria-labelledby="hero-h">
          <div className="mk-wrap mk-herocopy">
            <h1 id="hero-h">Spend less time managing clients. More time coaching them.</h1>
            <div className="mk-heroside">
              <p className="mk-for">The coaching platform built for personal trainers</p>
              <p>Manage your clients, training programmes, nutrition, check-ins and progress in one place, and give every client an app that makes your coaching feel as good as it is.</p>
              <div className="mk-cta">
                <Link className="mk-btn" href="/start">Get started for free</Link>
                <a className="mk-btn line" href="#tour">Explore the platform</a>
              </div>
              <p className="mk-fine">Free for your first 5 clients. No credit card required.</p>
            </div>
          </div>
          <div className="mk-wrap"><HeroStage /></div>
        </section>

        <section className="mk-why" aria-labelledby="why-h">
          <div className="mk-wrap">
            <div className="mk-head">
              <h2 id="why-h">Your coaching business deserves more than a collection of spreadsheets.</h2>
              <p>By the time you’ve opened the sheet, the form and three chat threads, the coaching hasn’t started. CoachMetric keeps all of it on one record for each client.</p>
            </div>
            <div className="mk-merge">
              <ul className="mk-loose" aria-label="Where client information often lives">
                {SCATTERED.map(([where, what]) => <li key={where}><b>{where}</b><span>{what}</span></li>)}
              </ul>
              <svg className="mk-lines" viewBox="0 0 100 600" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                {SCATTERED.map(([k], i) => <path key={k} d={`M0 ${50 + i * 100} C 60 ${50 + i * 100}, 45 300, 100 300`} />)}
              </svg>
              <figure className="mk-one">
                <div className="mk-screen">
                  <Shot name="coach-client-profile" narrow="pocket-client-profile" narrowSizes="(max-width: 420px) 88vw, 370px" sizes="(min-width: 1360px) 830px, (min-width: 1024px) 60vw, 92vw" alt="One client’s record, with tabs for progress, check-ins, training, habits, nutrition, wearables and goals" />
                  <span className="mk-mark" aria-hidden="true" style={{ left: `${tabs[0]}%`, top: `${tabs[1]}%`, width: `${tabs[2]}%`, height: `${tabs[3]}%` }}><b>One client, one record</b></span>
                </div>
              </figure>
            </div>
          </div>
        </section>

        <section className="mk-tourwrap" id="tour" aria-labelledby="tour-h">
          <div className="mk-wrap">
            <div className="mk-head">
              <h2 id="tour-h">Have a proper look around.</h2>
              <p>These are screens from the current version of CoachMetric. The coach, the clients and their numbers are made up.</p>
            </div>
            <ProductTour />
          </div>
        </section>

        <section className="mk-coaches" id="coaches" aria-labelledby="coach-h">
          <div className="mk-wrap">
            <div className="mk-head">
              <h2 id="coach-h">A complete view of every client, without the administrative burden.</h2>
              <p>A morning of check-ins, from the first name on the list to next week’s plan.</p>
            </div>
            <ol className="mk-morning">
              {COACH.map((c) => (
                <li key={c.shot} className={c.shot}>
                  <div className="mk-crop"><Shot name={c.shot} narrow={c.narrow} narrowSizes="92vw" alt={c.alt} sizes="(min-width: 1024px) 640px, 92vw" /></div>
                  <div className="mk-said"><h3>{c.h}</h3><p>{c.p}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mk-clients" id="clients" aria-labelledby="client-h">
          <div className="mk-wrap mk-head">
            <h2 id="client-h">Give your clients a coaching experience worth staying for.</h2>
            <p>They train, log and hear from you in one app. It opens from a link, sits on their Home Screen, and carries your name, colours and logo.</p>
          </div>
          <ClientJourney />
        </section>

        <section className="mk-insights" id="insights" aria-labelledby="ins-h">
          <div className="mk-wrap mk-split">
            <div className="mk-splittext">
              <h2 id="ins-h">Know which clients need your attention, and why.</h2>
              <p>CoachMetric compares each client’s last fortnight with the one before and flags what slipped: planned sessions, habits, logging, steps or check-ins. It also spots lifts that have stopped moving.</p>
              <p>After each week closes you get a short written summary with one thing to ask and one thing to do next.</p>
              <p className="mk-aside">Every flag shows the figures behind it, worked out by fixed rules from that client’s own records. You decide what to do: nothing is sent and no programme changes by itself. Insights are optional; turn them on under AI assistance in Settings.</p>
            </div>
            <div className="mk-evidence">
              <figure><figcaption>A flag, with its reasons</figcaption><div className="mk-crop"><Shot name="coach-signals" narrow="pocket-signals" narrowSizes="92vw" alt="Three flags for one client: planned sessions down from 50% to 17%, habits down, and two weekly check-ins overdue" sizes="(min-width: 1024px) 660px, 92vw" /></div></figure>
              <figure className="late"><figcaption>A weekly summary</figcaption><div className="mk-crop"><Shot name="coach-summary" alt="Weekly summary: a win, a change, a question to ask and a next step, written from the client’s records by fixed rules" sizes="(min-width: 1024px) 420px, 92vw" /></div></figure>
            </div>
          </div>
        </section>

        <section className="mk-device" id="connected" aria-labelledby="dev-h">
          <div className="mk-wrap mk-split flip">
            <div className="mk-splittext">
              <h2 id="dev-h">See the days between the sessions.</h2>
              <p>Clients who wear a WHOOP can connect it themselves and choose which measurements you see, such as sleep, recovery and resting heart rate. They can change their mind at any time.</p>
              <p>You get their trends beside the training you set, so a flat week has some context.</p>
              <p className="mk-aside">WHOOP is the only device you can connect today. CoachMetric isn’t endorsed by or affiliated with WHOOP. The readings shown are invented.</p>
              <Enlarge name="connected-fitness" alt="Wearable analytics for one client" />
            </div>
            <div className="mk-screen"><Shot name="connected-fitness" narrow="pocket-connected-fitness" narrowSizes="(max-width: 420px) 88vw, 370px" sizes="(min-width: 1360px) 760px, (min-width: 1024px) 56vw, 92vw" alt="Wearable analytics for one client: connected device, steps and sleep, marked as demo data" /></div>
          </div>
        </section>

        <section className="mk-price lprice" id="pricing" aria-labelledby="price-h">
          <div className="mk-wrap">
            <div className="mk-head">
              <h2 id="price-h">Every feature. Every plan.</h2>
              <p>Only pay more when your coaching business grows. Full access to CoachMetric from day one. No locked features. No per-client surcharges within your plan. Just simple, predictable pricing.</p>
            </div>
            <Pricing />
            <p className="mk-fine">Prices in pounds sterling, billed monthly. Everyone starts free on Starter, with no card needed.</p>
          </div>
        </section>

        <section className="mk-trust" aria-labelledby="trust-h">
          <div className="mk-wrap mk-trustgrid">
            <h2 id="trust-h">Your clients trust you with a lot. Here’s how we look after it.</h2>
            <dl>
              <div><dt>Kept in the EU</dt><dd>Application data is stored in Ireland, and encrypted in transit and at rest.</dd></div>
              <div><dt>Kept apart</dt><dd>Clients join by your invitation. Your workspace is separate from every other coach’s, and clients only see their own records.</dd></div>
              <div><dt>Yours to take</dt><dd>Export any client’s data from their profile, and ask us to delete your workspace when you leave.</dd></div>
              <div><dt>Run by people you can reach</dt><dd>CoachMetric is a trading name of {LEGAL.entity}, registered in England and Wales, number {LEGAL.company}. Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</dd></div>
            </dl>
          </div>
        </section>

        <section className="mk-faq" id="faq" aria-labelledby="faq-h">
          <div className="mk-wrap mk-faqgrid">
            <div>
              <h2 id="faq-h">Questions coaches ask us</h2>
              <p>Can’t see yours? Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a> and the founder will reply.</p>
            </div>
            <div className="faqlist">
              {FAQS.map(([q, a]) => (
                <details key={q} name="faq" className="faq">
                  <summary>{q}<span className="faqicon" aria-hidden="true" /></summary>
                  <div className="faqa"><p>{a}</p></div>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="mk-end" aria-labelledby="end-h">
          <div className="mk-wrap">
            <h2 id="end-h">Bring your first five clients across this week.</h2>
            <div>
              <p>Create your account, build a programme and send the invitations. It costs nothing until you need a sixth place.</p>
              <div className="mk-cta">
                <Link className="mk-btn" href="/start">Get started for free</Link>
                <a className="mk-btn line" href={`mailto:${CONTACT}`}>Ask us a question</a>
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer className="mk-foot">
        <div className="mk-wrap">
          <span className="mk-brand"><Logo size={24} /> CoachMetric</span>
          <nav aria-label="Footer">
            {NAV.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
            <Link href="/sign-in">Sign in</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><a href={`mailto:${CONTACT}`}>Contact</a>
          </nav>
          <small>© 2026 {LEGAL.entity}, trading as CoachMetric. Company number {LEGAL.company}.</small>
        </div>
      </footer>
      <BackToTop />
      <Effects scope="landing" />
    </main>
  )
}
