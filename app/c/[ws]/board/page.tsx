import { loadMyClient } from '@/lib/app/context'
import { BoardFeed, answerState } from '@/components/board/BoardFeed'
import { answersOpen } from '@/lib/app/board'
import type { FeedItem } from '@/components/board/BoardView'
import { ITEM_COLS } from '@/lib/app/board-data'
import { PageHeader, EmptyState } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

// CM17 the client's noticeboard. Row-level security returns only published items this client may see.
export default async function ClientBoard({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadMyClient(ws)
  const { data, error } = await supabase.from('board_items').select(ITEM_COLS).eq('workspace_id', ws).eq('status', 'published')
    .order('published_at', { ascending: false }).limit(100)
  if (error) throw new Error('load_failed')
  const items = (data ?? []) as unknown as (FeedItem & { kind: string })[]
  const ids = items.map((i) => i.id)
  const [votes, rsvps] = ids.length ? await Promise.all([
    supabase.from('board_votes').select('item_id').in('item_id', ids),
    supabase.from('board_rsvps').select('item_id, response').in('item_id', ids),
  ]) : [{ data: [] }, { data: [] }]
  const voted = new Set((votes.data ?? []).map((v) => v.item_id as string))
  const rsvp = new Map((rsvps.data ?? []).map((r) => [r.item_id as string, r.response as string]))
  const states = new Map<string, string>()
  for (const i of items) {
    const s = answerState(i.kind, { vote: voted.has(i.id), rsvp: rsvp.get(i.id) }, answersOpen(i))
    if (s) states.set(i.id, s)
  }
  return (
    <>
      <PageHeader title="Board" sub="Updates, guides, events and polls from your coach." />
      {items.length ? <BoardFeed items={items} base={`/c/${ws}/board`} tz={workspace.time_zone} states={states} />
        : <div className="card"><EmptyState photo="group" title="Nothing here yet.">When your coach posts an update, a guide, an event or a poll, it shows here and in your alerts.</EmptyState></div>}
    </>
  )
}
