import { loadCoach } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { BoardFeed, answerState } from '@/components/board/BoardFeed'
import { answersOpen, newClientView, type BoardItem } from '@/lib/app/board'
import { ITEM_COLS } from '@/lib/app/board-data'

export const dynamic = 'force-dynamic'

// What a client who joins today would see: published items for Everyone. Items for chosen clients are left out,
// because a new client would not be on those lists.
export default async function BoardPreview({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadCoach(ws)
  const { data, error } = await supabase.from('board_items').select(ITEM_COLS).eq('workspace_id', ws).eq('status', 'published').eq('audience', 'everyone')
    .order('published_at', { ascending: false }).limit(100)
  if (error) throw new Error('load_failed')
  const items = newClientView((data ?? []) as unknown as BoardItem[])
  const states = new Map<string, string>()
  for (const i of items) { const s = answerState(i.kind, {}, answersOpen(i)); if (s) states.set(i.id, s) }
  return (
    <>
      <PageHeader title="Preview as a new client" back={{ href: `/coach/${ws}/board`, label: 'Noticeboard' }}
        sub="What someone who joins today sees. Items for chosen clients and drafts are left out." />
      <div className="clientframe" aria-label="Client view">
        <div className="clientframebar"><span className="sbadge muted">Preview</span><span className="small muted">Answers are switched off here.</span></div>
        <h2 className="clientframeh">Board</h2>
        {items.length ? <BoardFeed items={items} base={`/coach/${ws}/board/preview`} tz={workspace.time_zone} states={states} />
          : <p className="empty">A new client would see an empty board. Publish an item for Everyone to change that.</p>}
      </div>
    </>
  )
}
