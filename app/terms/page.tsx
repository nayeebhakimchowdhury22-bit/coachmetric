import type { Metadata } from 'next'
import { LegalPage } from '@/components/LegalPage'
import { CONTACT, LEGAL } from '@/lib/legal'

export const metadata: Metadata = { title: 'Terms · CoachMetric', description: 'The terms for coaches using CoachMetric.' }

// A plain-English outline for the founder's adviser to turn into the final agreement. Prices match
// components/Pricing.tsx (set 20 Dec 2026). Placeholders in [square brackets] stay visible on purpose.
export default function Terms() {
  const mail = <a href={`mailto:${CONTACT}`}>{CONTACT}</a>
  return (
    <LegalPage title="Terms of service" current="terms">
      <p>
        These terms are between you, the coach, and {LEGAL.entity}, trading as CoachMetric, a company registered in England and Wales
        (company number {LEGAL.company}), whose registered office is at {LEGAL.address} (“we”). By creating a coach account you agree to them.
        Clients who join through a coach’s invitation use CoachMetric under their coach’s arrangement and never pay us.
      </p>

      <h2>Who can use CoachMetric</h2>
      <p>
        CoachMetric is for coaches and their clients aged 18 and over. Only invite people who have agreed to work with you
        through CoachMetric. Keep your sign-in secure and don’t share your account.
      </p>

      <h2>Plans and payment</h2>
      <p>Every plan includes every feature. Plans differ only by how many active clients you can have.</p>
      <table>
        <thead><tr><th scope="col">Plan</th><th scope="col">Price</th><th scope="col">Active clients</th></tr></thead>
        <tbody>
          <tr><td>Starter</td><td>Free</td><td>Up to 5</td></tr>
          <tr><td>Pro</td><td>£25 a month</td><td>Up to 40</td></tr>
          <tr><td>Elite</td><td>£50 a month</td><td>Up to 150</td></tr>
          <tr><td>Enterprise</td><td>Agreed with you</td><td>More than 150</td></tr>
        </tbody>
      </table>
      <p>
        Paid plans are billed monthly in advance through Stripe. CoachMetric isn’t VAT registered, so no VAT is charged. You can
        cancel at any time from Settings; your plan runs to the end of the month you’ve paid for and we don’t refund part
        months. We’ll give you at least 30 days’ notice of any price change.
      </p>

      <h2>Your clients’ information</h2>
      <p>
        You decide what you collect about your clients and why, and you’re responsible for telling them. We process it only
        to provide CoachMetric, under our data processing agreement, which forms part of these terms. We’ll send you a copy
        on request: email {mail}. See our <a href="/privacy">privacy notice</a> for how we handle information.
      </p>

      <h2>Not medical advice</h2>
      <p>
        CoachMetric is a coaching tool. It does not diagnose, treat or give medical advice, and it isn’t for emergencies.
        Summaries, flags and draft replies from the optional assistance features in Settings are worked out by fixed rules from your clients’ records. They are drafts for you to check; you are responsible for what you send your clients.
      </p>

      <h2>Fair use</h2>
      <p>
        Don’t use CoachMetric for anything unlawful, to upload content you don’t have the right to use, or to try to access
        another coach’s workspace. We may suspend an account that does, and will tell you why.
      </p>

      <h2>Leaving</h2>
      <p>
        After you close your account you can still download each client’s data for 30 days. After that we delete your
        workspace, except anything the law requires us to keep.
      </p>

      <h2>Availability and support</h2>
      <p>
        We work to keep CoachMetric available but can’t promise it will never be interrupted. Features may change as we
        improve the product; we’ll tell you before removing anything you rely on. Support is by email at {mail}, on UK
        working days.
      </p>

      <h2>Liability</h2>
      <p>Our total liability to you under or in connection with these terms is limited to £1 million. Nothing in these terms limits liability that cannot be limited by law.</p>

      <h2>Changes and law</h2>
      <p>
        We’ll give you at least 30 days’ notice of changes to these terms that affect you. These terms are governed by the
        law of England and Wales, and the courts of England and Wales deal with any dispute.
      </p>
      <p>Further legal information, including our data processing agreement, is available on request from {mail}.</p>
    </LegalPage>
  )
}
