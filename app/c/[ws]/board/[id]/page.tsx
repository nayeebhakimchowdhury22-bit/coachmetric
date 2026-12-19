import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { loadMyClient } from '@/lib/app/context'
import { BoardView } from '@/components/board/BoardView'
import { PollControl, RsvpControl } from '@/components/board/BoardAnswers'
import { answersOpen, countsFor, type BoardItem } from '@/lib/app/board'
import { ITEM_COLS, loadCounts } from '@/lib/app/board-data'
import { Icon } from '@/components/Icon'

export const dynamic = 'force-dynamic'

// One item. Access is checked again here: an item this client can no longer see (archived, taken off the list,
// or the client archived) is simply not found, even from an old link or alert.
export default async function ClientBoardItem({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const { supabase, workspace } = await loadMyClient(ws)
  const { data } = await supabase.from('board_items').select(ITEM_COLS).eq('workspace_id', ws).eq('id', id).eq('status', 'published').maybeSingle()
  if (!data) notFound()
  const item = data as unknown as BoardItem
  const [options, vote, rsvp, counts] = await Promise.all([
    item.kind === 'poll' ? supabase.from('board_poll_options').select('id, label, position').eq('item_id', id).order('position') : Promise.resolve({ data: [] }),
    item.kind === 'poll' ? supabase.from('board_votes').select('option_id').eq('item_id', id).maybeSingle() : Promise.resolve({ data: null }),
    item.kind === 'event' ? supabase.from('board_rsvps').select('response').eq('item_id', id).maybeSingle() : Promise.resolve({ data: null }),
    item.kind === 'poll' || item.kind === 'event' ? loadCounts(supabase, ws, [id]) : Promise.resolve([]),
  ])
  const c = Object.fromEntries(countsFor(counts, id))
  return (
    <>
      <p><Link className="backlink" href={`/c/${ws}/board`}><Icon name="arrowLeft" size={16} />Board</Link></p>
      <section className="card">
      <BoardView item={item} tz={workspace.time_zone}>
        {item.kind === 'event' ? <RsvpControl ws={ws} item={id} mine={(rsvp.data as { response: 'going' | 'not_going' } | null)?.response ?? null} counts={c} open={answersOpen(item)} /> : null}
        {item.kind === 'poll' ? <PollControl ws={ws} item={id} options={(options.data ?? []) as { id: string; label: string }[]} mine={(vote.data as { option_id: string } | null)?.option_id ?? null} counts={c} /> : null}
      </BoardView>
      </section>
    </>
  )
}
