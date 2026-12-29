import { Shell } from '@/components/Shell'
import '@/app/client.css'
import '@/app/immersive.css'
import '@/app/mobile.css'
import { cookies } from 'next/headers'
import { clientTabs } from '@/components/tabs'
import { loadWorkspace } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { brandStyle, businessIdentity } from '@/lib/app/brand'
import { unreadAlerts } from '@/lib/app/alert-data'
import { myThread } from '@/lib/app/message-data'
import { brandAssetPath, shellLogo } from '@/lib/app/logo-check'
import type { Metadata } from 'next'
import { Effects, BackToTop } from '@/components/Effects'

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
  const [{ data: me }, alerts, thread, jar] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle(),
    unreadAlerts(supabase, ws),
    myThread(supabase, ws),
    cookies(),
  ])
  const t = jar.get('cm-theme')?.value
  const theme = t === 'light' || t === 'dark' ? t : 'system'
  // The coach's frame (design tokens, top bar, account menu with light/dark), in its client form:
  // a bottom tab bar with "More" on phones, the coach's brand colour and logo throughout.
  return (
    <Shell wide client ws={ws} theme={theme} title={businessIdentity(workspace)} brand={brandStyle(workspace)} logo={shellLogo(ws, workspace)} role="Client" person={me?.display_name ?? 'You'} sections={clientTabs(ws, alerts, thread ? thread.unread : null, workspace.nutrition_on)} alerts={{ href: `/c/${ws}/alerts`, unread: alerts }}
      messages={thread ? { href: `/c/${ws}/messages`, unread: thread.unread } : undefined}
      newLabel="Log" newItems={[
        { label: 'Daily log', href: `/c/${ws}#daily`, icon: 'activity' },
        { label: 'Start a workout', href: `/c/${ws}/train`, icon: 'dumbbell' },
        { label: 'Progress photo', href: `/c/${ws}/photos`, icon: 'camera' },
        { label: 'Weekly check-in', href: `/c/${ws}/checkin`, icon: 'clipboard' },
        ...(thread?.enabled ? [{ label: 'Message your coach', href: `/c/${ws}/messages`, icon: 'message' as const }] : []),
      ]}>
      {children}
      <BackToTop />
      <Effects scope="client" />
    </Shell>
  )
}
