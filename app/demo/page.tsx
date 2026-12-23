import type { Metadata } from 'next'
import { DemoShell } from '@/components/marketing/DemoShell'
import { DemoBooking } from '@/components/marketing/DemoBooking'
import { demoSlots } from '@/lib/demo/server'
import { CONTACT } from '@/lib/legal'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Book a demo · CoachMetric', description: 'Pick a time for a 15 minute look around CoachMetric with its founder.' }

export default async function Demo() {
  const slots = await demoSlots()
  return (
    <DemoShell>
      <div className="dm-grid">
        <div className="dm-lead">
          <h1>Book a 15 minute demo</h1>
          <p>Have a look around CoachMetric with its founder. Bring your questions about clients, programmes and check-ins, and see how it would work for your coaching.</p>
        </div>
        {slots?.length ? <DemoBooking initial={slots} /> : (
          <section className="dm-card"><h2>Online booking isn’t available right now</h2>
            <p>Write to <a href={`mailto:${CONTACT}?subject=Demo%20request`}>{CONTACT}</a> with a few times that suit you and we’ll arrange it.</p></section>
        )}
      </div>
    </DemoShell>
  )
}
