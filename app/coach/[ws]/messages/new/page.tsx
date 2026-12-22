import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { loadThreadList } from '@/lib/app/message-list'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { NewMessage } from '@/components/messages/NewMessage'

export const dynamic = 'force-dynamic'
// Sending a message also sends its email, about half a minute later (lib/email/send-soon.ts).
export const maxDuration = 60

// The coach starts a conversation: choose any active client, write, send.
export default async function NewMessagePage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const { people } = await loadThreadList(supabase, ws)
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/messages`, label: 'Messages' }} title="New message" />
      <section className="card panel newmsg">
        {people.length ? <NewMessage ws={ws} people={people} />
          : <EmptyState icon="users" title="No active clients yet" action={<Link className="btn" href={`/coach/${ws}/invite`}>Invite a client</Link>}>Once a client joins, you can write to them here.</EmptyState>}
      </section>
    </>
  )
}
