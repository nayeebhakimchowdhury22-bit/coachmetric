import { Shell } from '@/components/Shell'
import { SignOut } from '@/components/SignOut'
import { clientTabs } from '@/components/tabs'
import { loadWorkspace } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { brandStyle, businessIdentity } from '@/lib/app/brand'
import { unreadAlerts } from '@/lib/app/alert-data'
import { brandAssetPath, shellLogo } from '@/lib/app/logo-check'
import type { Metadata } from 'next'

export const dynamic = 'force-dynamic'

// "Add to Home Screen" uses the coach's name and icon, and opens straight into this workspace.
export async function generateMetadata({ params }: { params: Promise<{ ws: string }> }): Promise<Metadata> {
  const { ws } = await params
  const { workspace } = await loadWorkspace(ws)
  const name = businessIdentity(workspace)
  return {
    manifest: `/brand/${ws}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: name.slice(0, 24), statusBarStyle: 'default' },
    ...(workspace.logo_version ? { icons: { icon: '/favicon.svg', apple: brandAssetPath(ws, workspace.logo_version, '180') } } : {}),
  }
}

export default async function ClientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadWorkspace(ws)
  const uid = await currentUserId()
  const [{ data: me }, alerts] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle(),
    unreadAlerts(supabase, ws),
  ])
  return (
    <Shell title={businessIdentity(workspace)} brand={brandStyle(workspace)} logo={shellLogo(ws, workspace)} role="Client" person={me?.display_name ?? 'You'} sections={clientTabs(ws, alerts)} footer={<SignOut />} alerts={{ href: `/c/${ws}/alerts`, unread: alerts }}>
      {children}
    </Shell>
  )
}
