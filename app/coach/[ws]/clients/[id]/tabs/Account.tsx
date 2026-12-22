import { EraseClient } from '@/components/PrivacyRequests'
import { ArchiveButton } from '../ClientControls'
import type { Ctx } from './ctx'
import Link from 'next/link'
import { MessagingSwitch } from '@/components/messages/MessagingControls'
import { ClientReminders } from '@/components/ReminderChoices'
import { ClientCheckinDay } from '@/components/CheckinDay'

export async function AccountTab({ supabase, ws, id, client }: Ctx) {
  const [{ data: t }, { data: rem }] = await Promise.all([
    supabase.from('message_threads').select('enabled').eq('workspace_id', ws).eq('client_id', id).maybeSingle(),
    supabase.rpc('client_reminder_settings', { ws, client: id }),
  ])
  const r = rem?.[0] ?? { daily: false, weekly: true, client_opted_out: false }
  return (
    <div className="tabgrid one">
      <section className="card panel">
        <div className="panelbar"><h2>Account</h2></div>
        <div className="panelbody"><ArchiveButton ws={ws} clientId={id} archived={!!client.archived_at} /></div>
      </section>
      <section className="card panel" id="checkin-day" aria-labelledby="acc-day">
        <div className="panelbar"><h2 id="acc-day">Check-in day</h2></div>
        <div className="panelbody"><ClientCheckinDay ws={ws} clientId={id} name={client.display_name} day={client.checkin_day} /></div>
      </section>
      <section className="card panel" aria-labelledby="acc-msg">
        <div className="panelbar"><h2 id="acc-msg">Messages</h2><Link className="small" href={`/coach/${ws}/messages/${id}`}>Open conversation</Link></div>
        <div className="panelbody"><MessagingSwitch ws={ws} clientId={id} name={client.display_name} on={!!t?.enabled} archived={!!client.archived_at} /></div>
      </section>
      <section className="card panel" aria-labelledby="acc-rem">
        <div className="panelbar"><h2 id="acc-rem">Reminder emails</h2></div>
        <div className="panelbody"><ClientReminders ws={ws} clientId={id} name={client.display_name} daily={r.daily} weekly={r.weekly} optedOut={r.client_opted_out} archived={!!client.archived_at} /></div>
      </section>
      <section className="card panel">
        <div className="panelbar"><h2>Their data</h2></div>
        <div className="panelbody">
          <p><a className="btn small secondary" href={`/coach/${ws}/clients/${id}/export`} download>Download their data</a></p>
          {client.archived_at ? <EraseClient ws={ws} clientId={id} name={client.display_name} /> : <p className="small muted">To erase a client’s data, archive them first.</p>}
        </div>
      </section>
    </div>
  )
}
