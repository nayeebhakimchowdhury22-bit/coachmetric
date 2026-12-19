import { loadCoach } from '@/lib/app/context'
import { loadAlerts } from '@/lib/app/alert-data'
import { kindsFor } from '@/lib/app/alerts'
import { AlertList } from '@/components/AlertList'
import { AlertSettings } from '@/components/AlertSettings'

export const dynamic = 'force-dynamic'

export default async function CoachAlerts({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadCoach(ws)
  const { items, more, muted } = await loadAlerts(supabase, ws, true)
  return (
    <>
      <h1>Alerts</h1>
      <p className="muted">What has happened since you last looked, oldest first. Shown here in the app only.</p>
      <AlertList ws={ws} role="coach" rows={items} tz={workspace.time_zone} more={more} />
      <AlertSettings ws={ws} kinds={kindsFor('coach')} muted={muted} />
    </>
  )
}
