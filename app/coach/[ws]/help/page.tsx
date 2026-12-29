import { loadCoach } from '@/lib/app/context'
import { Guide } from '@/components/Guide'
import { coachGuides } from '@/lib/app/guides'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

// CM21 help: short guides that can be replayed any time.
export default async function Help({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { workspace } = await loadCoach(ws)
  return (
    <>
      <PageHeader title="Help" />
      <div className="guidelist">{coachGuides(ws, workspace.nutrition_on).map((g) => <Guide key={g.id} {...g} />)}</div>
    </>
  )
}
