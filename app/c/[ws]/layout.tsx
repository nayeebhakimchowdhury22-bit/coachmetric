import { Shell } from '@/components/Shell'
import { SignOut } from '@/components/SignOut'
import { clientTabs } from '@/components/tabs'
import { loadWorkspace } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { brandStyle, businessIdentity } from '@/lib/app/brand'
import { unreadAlerts } from '@/lib/app/alert-data'

export const dynamic = 'force-dynamic'

export default async function ClientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadWorkspace(ws)
  const uid = await currentUserId()
  const [{ data: me }, alerts] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle(),
    unreadAlerts(supabase, ws),
  ])
  return (
    <Shell title={businessIdentity(workspace)} brand={brandStyle(workspace)} role="Client" person={me?.display_name ?? 'You'} sections={clientTabs(ws, alerts)} footer={<SignOut />} alerts={{ href: `/c/${ws}/alerts`, unread: alerts }}>
      {children}
    </Shell>
  )
}
