import { loadMyClient } from '@/lib/app/context'
import { Guide } from '@/components/Guide'
import { installSteps } from '@/lib/app/guides'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

export default async function ClientHelp({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  await loadMyClient(ws)
  return (
    <>
      <PageHeader title="Help" sub="Quick guides for getting the most from your coaching." />
      <Guide id="install" title="Install the app on your phone" intro="Add CoachMetric to your home screen so it opens like an app." steps={installSteps(`/c/${ws}`)} install />
      <Guide id="week" title="Your week with your coach" intro="How logging, check-ins and feedback fit together." steps={[
        { title: 'Do your daily check-in on Today', body: 'Fill in what you measured that day. Leave anything you didn\'t measure empty; an empty day is never treated as zero. Tap a day in the strip to fill in one you missed.', href: `/c/${ws}`, link: 'Go to Today' },
        { title: 'Train', body: 'Your coach\'s plan for the week is on the Train page. Log each session there when you finish it.', href: `/c/${ws}/train`, link: 'Go to Train' },
        { title: 'Send your weekly check-in', body: 'From Monday, answer a few quick questions about the week before. If you can\'t, you can ask your coach to skip that week.', href: `/c/${ws}/checkin`, link: 'Go to Check-in' },
        { title: 'Read your coach\'s reply', body: 'Feedback and any actions with due dates appear on Today once your coach sends them. Tick actions off as you do them.' },
      ]} />
    </>
  )
}
