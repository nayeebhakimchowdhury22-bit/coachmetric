import { Shell } from '@/components/Shell'
import { coachTabs } from '@/components/tabs'
import { loadCoach } from '@/lib/app/context'

export const dynamic = 'force-dynamic'

export default async function CoachLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { workspace } = await loadCoach(ws)
  return <Shell title={workspace.name} tabs={coachTabs(ws)}>{children}</Shell>
}
