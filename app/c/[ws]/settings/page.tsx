import Link from 'next/link'
import { loadMyClient } from '@/lib/app/context'
import { SignOut } from '@/components/SignOut'
import { Toggles } from './Toggles'
import { EmailReminders } from '@/components/EmailReminders'
import { ClientRequests, type Req } from '@/components/PrivacyRequests'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

const HINTS: Record<string, string> = {
  weight: 'Optional, and off unless you turn it on. While it is on, your coach can see your weekly average.',
  steps: 'Daily step count.',
  sleep_hours: 'Hours slept last night.',
  energy: 'How you feel today, 1 to 5.',
  hunger: 'How hungry you have been, 1 to 5.',
}

export default async function ClientSettings({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, client } = await loadMyClient(ws)
  const [defs, settings, reminders, updates, requests] = await Promise.all([
    supabase.from('metric_definitions').select('key, label'),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', client.id),
    supabase.rpc('my_email_reminders'),
    supabase.rpc('my_email_updates'),
    supabase.from('rights_requests').select('id, kind, status, received_at, due_at, outcome, client_id').eq('client_id', client.id).order('received_at', { ascending: false }).limit(20),
  ])
  const order = ['steps', 'sleep_hours', 'energy', 'hunger', 'weight']
  const items = (defs.data ?? []).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)).map((d) => ({
    key: d.key, label: d.label, hint: HINTS[d.key] ?? '',
    enabled: settings.data?.find((s) => s.metric_key === d.key)?.enabled ?? d.key !== 'weight',
  }))
  return (
    <>
      <PageHeader title="Settings" sub="Light or dark mode is in the menu under your initials." />
      <section className="setgroup">
        <h2>What you track</h2>
        <p className="small muted" style={{ margin: '0 4px 8px' }}>Switch off anything you'd rather not record. Past entries stay in your history.</p>
        {client.archived_at ? <p className="card notice">Settings are paused for your account.</p> : <Toggles ws={ws} items={items} />}
      </section>
      <section className="setgroup">
        <h2>Emails</h2>
        <EmailReminders kind="updates" initial={updates.data !== false} label="Messages, check-in replies and the noticeboard"
          hint="When your coach sends you a message, reviews your check-in or posts on the noticeboard. The email tells you it's there, never what it says." />
        <EmailReminders initial={reminders.data !== false} label="Check-in reminders"
          hint="On your check-in day if your weekly check-in is still to do, and in the evening if your coach has turned on daily reminders and you haven't logged anything. They never include your answers or measurements." />
      </section>
      <section className="setgroup">
        <h2>Your data</h2>
        <ClientRequests ws={ws} requests={(requests.data ?? []) as Req[]} archived={!!client.archived_at} />
        <p className="small muted">How your information is used: <Link href="/privacy">privacy notice</Link>.</p>
      </section>
      <section className="setgroup">
        <h2>Account</h2>
        <div className="card spread"><span>Signed in as <strong>{client.display_name}</strong>.</span><Link className="link" href="/reset">Change password</Link><SignOut /></div>
      </section>
    </>
  )
}
