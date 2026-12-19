import { loadCoach } from '@/lib/app/context'
import { Guide } from '@/components/Guide'
import { coachGuides } from '@/lib/app/guides'

export const dynamic = 'force-dynamic'

// CM21 help: short guides that can be replayed any time.
export default async function Help({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  await loadCoach(ws)
  return (
    <>
      <h1 style={{ marginBottom: 4 }}>Help</h1>
      <p className="muted" style={{ marginTop: 0 }}>Short guides you can replay whenever you need them.</p>
      {coachGuides(ws).map((g) => <Guide key={g.id} {...g} />)}
    </>
  )
}
