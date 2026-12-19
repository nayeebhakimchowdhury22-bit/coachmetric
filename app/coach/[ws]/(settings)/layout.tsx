import { loadCoach } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { SettingsNav } from '@/components/SettingsNav'

export const dynamic = 'force-dynamic'

// One Settings area for the workspace: profile and branding, preferences and emails, billing,
// clients' data requests, and (when switched on) list import. URLs stay as they were.
export default async function SettingsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const [requests, imports] = await Promise.all([
    supabase.from('rights_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).in('status', ['open', 'in_progress']),
    supabase.rpc('imports_on'),
  ])
  return (
    <>
      <PageHeader title="Settings" sub="Your profile and brand, workspace defaults, billing and your clients' data requests." />
      <SettingsNav ws={ws} requests={requests.count ?? 0} imports={imports.data === true} />
      {children}
    </>
  )
}
