import { loadMyClient } from '@/lib/app/context'
import { loadProgress } from '@/lib/app/progress'
import { ProgressTables } from '@/components/Progress'

export const dynamic = 'force-dynamic'

export default async function ClientProgress({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace, today, client } = await loadMyClient(ws)
  const [p, settings] = await Promise.all([
    loadProgress(supabase, client.id, today, 8),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', client.id).eq('metric_key', 'weight').maybeSingle(),
  ])
  return (
    <>
      <h1>Progress</h1>
      <p>The last 8 weeks.</p>
      <ProgressTables metrics={p.metrics} training={p.training} units={workspace.units} today={today} showWeight={!!settings.data?.enabled} />
    </>
  )
}
