import type { Metadata } from 'next'
import { LegalPage } from '@/components/LegalPage'
import { CONTACT, LEGAL } from '@/lib/legal'

export const metadata: Metadata = { title: 'Privacy notice · CoachMetric', description: 'How CoachMetric handles personal information.' }

// Plain-English notice describing what the app does today. Placeholders in [square brackets] and the
// "[Adviser to confirm …]" lines are left visible on purpose for the founder's adviser.
export default function Privacy() {
  const mail = <a href={`mailto:${CONTACT}`}>{CONTACT}</a>
  return (
    <LegalPage title="Privacy notice" current="privacy">
      <h2>Who we are</h2>
      <p>
        CoachMetric is provided by {LEGAL.entity}. Contact: {mail}.
      </p>
      <p>CoachMetric is software that online fitness coaches use to work with their clients. It is for adults (18 and over).</p>

      <h2>If you are a coach</h2>
      <p>
        For your own account we are the controller. We hold your name, email address, business name and logo, your
        settings, your password (stored only as a scrambled hash) and your billing records. We use them to run your account, take payment
        through Stripe, keep the service secure and contact you about your account.
      </p>
      <table>
        <tbody>
          <tr><th scope="row">Lawful basis</th><td>Contract (providing the service you signed up for), and legitimate interests for security and fraud prevention</td></tr>
          <tr><th scope="row">How long</th><td>While your account is open, and for 30 days after you close it. Billing records are kept for 6 years for tax.</td></tr>
        </tbody>
      </table>

      <h2>If you are a coach’s client</h2>
      <p>
        Your coach invites you and decides what is collected about you and why. Your coach is the controller; we process
        your information on their behalf under a written agreement with them. Depending on what your coach uses, this can
        include your check-ins (such as sleep, energy, training and habits), body weight if you turn it on, workouts you
        log, food you record or bring in from a food diary app, your written answers to forms, progress photos, messages with your coach and video replies from your coach.
      </p>
      <p>
        Some of this is health information. It is recorded only when you enter it or choose to share it. Body weight is off
        unless you turn it on.
      </p>
      <p>
        <strong>Wearables.</strong> If you connect a device such as WHOOP, we import the readings you choose, and they are
        shared with your coach only if you allow it. You can disconnect at any time in Settings.
      </p>
      <p>Your coach will tell you how long they keep your information. You can ask them, or us, about it at any time.</p>

      <h2>Assistance features</h2>
      <p>
        Optional summaries and flags for coaches are worked out by fixed rules inside CoachMetric. Nothing is sent to an
        outside AI provider.
      </p>

      <h2>If you book a demo</h2>
      <p>
        We are the controller. We keep your name, email address, the time you picked, when you said suits you and your time
        zone, so we can hold the demo and follow it up. Our lawful basis is legitimate interests: answering your request. We
        delete bookings 12 months after the demo, or sooner if you ask. To stop misuse of the form we also keep a scrambled
        version of your network address for two days.
      </p>

      <h2>Cookies</h2>
      <p>
        We use only the cookies the app needs to work: one that keeps you signed in, and one that remembers whether you
        chose light or dark mode. We use no analytics, advertising or tracking cookies, so we don’t ask for cookie consent.
      </p>

      <h2>Who helps us run CoachMetric</h2>
      <p>Our application data is stored in the European Union (Ireland). These providers process it for us:</p>
      <table>
        <thead><tr><th scope="col">Provider</th><th scope="col">What for</th></tr></thead>
        <tbody>
          <tr><td>Supabase</td><td>Database, sign-in, and storing photos and videos</td></tr>
          <tr><td>Vercel</td><td>Hosting the app</td></tr>
          <tr><td>Resend</td><td>Sending sign-in codes, invitations, demo confirmations, reminders, and notices of new messages, check-in replies and noticeboard posts</td></tr>
          <tr><td>Stripe</td><td>Coach subscription payments</td></tr>
          <tr><td>WHOOP</td><td>Wearable readings, only where a client has connected their device</td></tr>
        </tbody>
      </table>
      <p>
        Some of these providers are based in the United States. Where information goes there, it is protected by the UK
        Extension to the EU–US Data Privacy Framework or the UK’s approved contract clauses.
      </p>
      <p>We never sell personal information or use it for advertising.</p>

      <h2>Keeping it safe</h2>
      <p>Each workspace is kept separate, passwords are stored only as scrambled hashes, and data is encrypted in transit and at rest.</p>

      <h2>Your rights</h2>
      <p>
        You can ask for a copy of your information, ask for it to be corrected or deleted, object to how it is used, or ask
        for its use to be limited. Clients can download their data and make these requests in Settings in the app; we pass
        requests to your coach where they decide. Anyone can email {mail}.
      </p>
      <p>
        If you’re unhappy with how we handle your information, please tell us first. You can also complain to the
        Information Commissioner’s Office at <a href="https://ico.org.uk/make-a-complaint/">ico.org.uk</a>.
      </p>

      <h2>Changes to this notice</h2>
      <p>If we change this notice in a way that matters, we’ll tell you in the app or by email before the change applies.</p>
      <p>Further legal information is available on request from {mail}.</p>
    </LegalPage>
  )
}
