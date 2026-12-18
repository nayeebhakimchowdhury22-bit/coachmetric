import { Shell } from '@/components/Shell'
import { clientTabs } from '@/components/tabs'
import { loadWorkspace } from '@/lib/app/context'

export const dynamic = 'force-dynamic'

export default async function ClientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { workspace } = await loadWorkspace(ws)
  return <Shell title={workspace.name} tabs={clientTabs(ws)}>{children}</Shell>
}
