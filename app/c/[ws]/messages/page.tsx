import { loadMyClient } from '@/lib/app/context'
import { loadConversation } from '@/lib/app/message-data'
import { replyText } from '@/lib/app/messages'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { Icon } from '@/components/Icon'
import { Conversation } from '@/components/messages/Conversation'

export const dynamic = 'force-dynamic'
// Sending a message also sends its email, about half a minute later (lib/email/send-soon.ts).
export const maxDuration = 60

// The client's conversation with their coach (CM16). Off until the coach turns it on for this client.
export default async function ClientMessages({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace, client } = await loadMyClient(ws)
  const [conv, settings, coaches] = await Promise.all([
    loadConversation(supabase, ws, client.id),
    supabase.from('workspaces').select('message_hours, reply_hours').eq('id', ws).single(),
    supabase.rpc('coach_names', { ws }),
  ])
  const coach = (coaches.data as { display_name: string }[] | null)?.[0]?.display_name ?? 'your coach'
  const enabled = !!conv.thread?.enabled && !client.archived_at
  if (!conv.thread && !conv.msgs.length) {
    return (
      <>
        <PageHeader title="Messages" />
        <div className="card"><EmptyState icon="message" title="Messages aren't on yet">Your coach hasn&apos;t turned on messages for you. Your check-ins and their feedback still reach them as usual.</EmptyState></div>
      </>
    )
  }
  // Read when opened; the conversation marks later messages read as they arrive.
  if (conv.thread && conv.thread.last_message_at && (!conv.thread.client_read_at || conv.thread.last_message_at > conv.thread.client_read_at)) {
    await supabase.rpc('read_messages', { ws, client: client.id })
  }
  const hours = settings.data?.message_hours, reply = replyText(settings.data?.reply_hours)
  return (
    <>
      <PageHeader title={coach} sub="Messages" />
      {hours || reply ? (
        <div className="chathours" role="note">
          <Icon name="clock" size={16} />
          <span>{hours ? <><strong>Hours:</strong> {hours}</> : null}{hours && reply ? ' · ' : null}{reply}</span>
        </div>
      ) : null}
      <Conversation ws={ws} client={client.id} coach={false} tz={workspace.time_zone} initial={conv.msgs} enabled={enabled} more={conv.more}
        me="You" other={coach}
        closedNote={client.archived_at ? 'Your coaching is paused, so new messages are off. Earlier messages stay here.' : `${coach} has turned messages off for now. Earlier messages stay here.`} />
    </>
  )
}
