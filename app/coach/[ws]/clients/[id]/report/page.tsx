import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { loadProgress } from '@/lib/app/progress'
import { ProgressTables } from '@/components/Progress'
import { PrintButton } from './PrintButton'

export const dynamic = 'force-dynamic'

// A private, printable 8-week summary. It is only ever rendered for the signed-in coach
// (never cached, never indexed) and contains no answers or notes beyond the weekly summaries.
export default async function Report({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const { supabase, workspace, today } = await loadCoach(ws)
  const { data: client } = await supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).eq('id', id).maybeSingle()
  if (!client) notFound()
  const [p, settings] = await Promise.all([
    loadProgress(supabase, id, today, 8),
    supabase.from('client_metric_settings').select('enabled').eq('client_id', id).eq('metric_key', 'weight').maybeSingle(),
  ])
  const fmt = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  return (
    <>
      <div className="spread noprint"><p className="small">Private. Print it or save it as a PDF from the print dialog.</p><PrintButton /></div>
      <h1>{client.display_name}</h1>
      <p>{workspace.name} · {fmt(p.from)} to {fmt(today)} · Confidential</p>
      <ProgressTables metrics={p.metrics} training={p.training} units={workspace.units} today={today} showWeight={!!settings.data?.enabled} />
      <p className="small muted">This summary shows recorded values only. It is not medical advice.</p>
    </>
  )
}
