import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { loadConversation } from '@/lib/app/message-data'
import { loadThreadList } from '@/lib/app/message-list'
import { PageHeader } from '@/components/PageHeader'
import { Conversation } from '@/components/messages/Conversation'
import { ThreadList } from '@/components/messages/ThreadList'
import { MessagingSwitch } from '@/components/messages/MessagingControls'
import Link from 'next/link'

export const dynamic = 'force-dynamic'
// Sending a message also sends its email, about half a minute later (lib/email/send-soon.ts).
export const maxDuration = 60

// One conversation. On wide screens the other conversations stay listed beside it.
export default async function CoachConversation({ params }: { params: Promise<{ ws: string; client: string }> }) {
  const { ws, client: id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const { supabase, workspace, today } = await loadCoach(ws)
  const [{ data: client }, conv, list] = await Promise.all([
    supabase.from('client_profiles').select('id, display_name, archived_at').eq('workspace_id', ws).eq('id', id).maybeSingle(),
    loadConversation(supabase, ws, id),
    loadThreadList(supabase, ws),
  ])
  if (!client) notFound()
  const t = conv.thread
  if (t && t.last_message_at && (!t.coach_read_at || t.last_message_at > t.coach_read_at)) {
    await supabase.rpc('read_messages', { ws, client: id })
    const me = list.items.find((i) => i.id === id)
    if (me) me.unread = false
  }
  const enabled = !!t?.enabled && !client.archived_at
  const others = list.items.some((i) => i.id !== id)
  return (
    <>
      <PageHeader title={client.display_name} crumbs={[{ href: `/coach/${ws}/messages`, label: 'Messages' }]}
        actions={<Link className="btn small secondary" href={`/coach/${ws}/clients/${id}`}>Profile</Link>} />
      {/* the side list only when there is another conversation to switch to; otherwise the thread takes the width */}
      <div className={others ? 'msgsplit' : 'msgsplit solo'}>
        {others ? (
          <aside className="card panel msgside" aria-label="Other conversations">
            <ThreadList ws={ws} items={list.items} current={id} tz={workspace.time_zone} today={today} />
          </aside>
        ) : null}
        <section className="card panel msgmain" aria-label={`Messages with ${client.display_name}`}>
          <Conversation ws={ws} client={id} coach tz={workspace.time_zone} initial={conv.msgs} enabled={enabled} more={conv.more}
            me="You" other={client.display_name}
            closedNote={client.archived_at ? `${client.display_name} is archived, so messages are off. Earlier messages stay here.` : `Messages are off for ${client.display_name}. Turn them on below to write.`} />
          <div className="msgfoot">
            <MessagingSwitch ws={ws} clientId={id} name={client.display_name} on={!!t?.enabled} archived={!!client.archived_at} />
          </div>
        </section>
      </div>
    </>
  )
}
