import { loadCoach } from '@/lib/app/context'
import { loadThreadList } from '@/lib/app/message-list'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { ThreadList } from '@/components/messages/ThreadList'
import { MessagingBulk } from '@/components/messages/MessagingControls'
import Link from 'next/link'

export const dynamic = 'force-dynamic'

// CM16. Conversations with clients. Nothing is on until the coach turns it on, per client or for everyone.
export default async function CoachMessages({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ view?: string }> }) {
  const { ws } = await params
  const { view } = await searchParams
  const { supabase, workspace, today } = await loadCoach(ws)
  const { items, activeIds, off } = await loadThreadList(supabase, ws)
  const unread = items.filter((i) => i.unread)
  const shown = view === 'unread' ? unread : items
  return (
    <>
      <PageHeader title="Messages" sub={<>Your hours and usual reply time are shown to clients. Set them in <Link className="link" href={`/coach/${ws}/settings#s-msg`}>Settings</Link>.</>} />
      <section className="card panel">
        <div className="panelbar">
          <h2>Conversations</h2>
          <nav className="segl" aria-label="Show">
            <Link href={`/coach/${ws}/messages`} aria-current={view !== 'unread' ? 'page' : undefined}>All</Link>
            <Link href={`/coach/${ws}/messages?view=unread`} aria-current={view === 'unread' ? 'page' : undefined}>Unread{unread.length ? ` (${unread.length})` : ''}</Link>
          </nav>
        </div>
        {shown.length ? <ThreadList ws={ws} items={shown} tz={workspace.time_zone} today={today} />
          : <EmptyState icon="message" title={view === 'unread' ? 'All caught up' : 'No conversations yet'}>
              {view === 'unread' ? 'Every message has been read.' : 'Turn messages on for a client below, then either of you can write.'}
            </EmptyState>}
      </section>
      <section className="card panel">
        <div className="panelbar"><h2>Who can message you</h2></div>
        <div className="panelbody"><MessagingBulk ws={ws} activeIds={activeIds} off={off} /></div>
      </section>
    </>
  )
}
