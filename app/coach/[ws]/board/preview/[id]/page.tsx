import { notFound } from 'next/navigation'
import { z } from 'zod'
import { loadCoach } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { BoardView } from '@/components/board/BoardView'
import { PollControl, RsvpControl } from '@/components/board/BoardAnswers'
import { answersOpen, countsFor, type BoardItem } from '@/lib/app/board'
import { ITEM_COLS, loadCounts } from '@/lib/app/board-data'

export const dynamic = 'force-dynamic'

// One item as a new client sees it. Only published Everyone items are part of the preview.
export default async function BoardPreviewItem({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const { supabase, workspace } = await loadCoach(ws)
  const { data } = await supabase.from('board_items').select(ITEM_COLS).eq('workspace_id', ws).eq('id', id).eq('status', 'published').eq('audience', 'everyone').maybeSingle()
  if (!data) notFound()
  const item = data as unknown as BoardItem
  const [options, counts] = await Promise.all([
    item.kind === 'poll' ? supabase.from('board_poll_options').select('id, label, position').eq('item_id', id).order('position') : Promise.resolve({ data: [] }),
    loadCounts(supabase, ws, item.kind === 'poll' || item.kind === 'event' ? [id] : []),
  ])
  const c = Object.fromEntries(countsFor(counts, id))
  return (
    <>
      <PageHeader title={item.title} crumbs={[{ href: `/coach/${ws}/board`, label: 'Noticeboard' }, { href: `/coach/${ws}/board/preview`, label: 'Preview as a new client' }]} />
      <div className="clientframe" aria-label="Client view">
        <div className="clientframebar"><span className="sbadge muted">Preview</span><span className="small muted">Answers are switched off here.</span></div>
        <BoardView item={item} tz={workspace.time_zone} heading="h2">
          {item.kind === 'event' ? <RsvpControl ws={ws} item={id} mine={null} counts={c} open={answersOpen(item)} preview /> : null}
          {item.kind === 'poll' ? <PollControl ws={ws} item={id} options={(options.data ?? []) as { id: string; label: string }[]} mine={null} counts={c} preview /> : null}
        </BoardView>
      </div>
    </>
  )
}
