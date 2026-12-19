import { loadCoach } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { KINDS, blankItem, isKind } from '@/lib/app/board'
import { zoneList } from '@/lib/app/zones'
import { BoardEditor } from '../BoardEditor'

export const dynamic = 'force-dynamic'

export default async function NewBoardItem({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ kind?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const kind = isKind(sp.kind) ? sp.kind : 'post'
  const { supabase, workspace } = await loadCoach(ws)
  const { data: clients } = await supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).is('archived_at', null).order('display_name').limit(1000)
  return (
    <>
      <PageHeader title={`New ${KINDS[kind].label.toLowerCase()}`} back={{ href: `/coach/${ws}/board`, label: 'Noticeboard' }} sub={KINDS[kind].hint} />
      <BoardEditor key={kind} ws={ws} initial={blankItem(kind, workspace.time_zone)} zones={zoneList(workspace.time_zone)}
        clients={(clients ?? []).map((c) => ({ id: c.id as string, name: c.display_name as string }))} />
    </>
  )
}
