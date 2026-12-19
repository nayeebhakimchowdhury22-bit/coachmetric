import { loadMyClient } from '@/lib/app/context'
import { loadAlerts } from '@/lib/app/alert-data'
import { kindsFor } from '@/lib/app/alerts'
import { AlertList } from '@/components/AlertList'
import { AlertSettings } from '@/components/AlertSettings'

export const dynamic = 'force-dynamic'

export default async function ClientAlerts({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadMyClient(ws)
  const { items, more, muted } = await loadAlerts(supabase, ws, false)
  return (
    <>
      <h1>Alerts</h1>
      <p className="muted">News from your coach, oldest first. Shown here in the app only.</p>
      <AlertList ws={ws} role="client" rows={items} tz={workspace.time_zone} more={more} />
      <AlertSettings ws={ws} kinds={kindsFor('client')} muted={muted} />
    </>
  )
}
