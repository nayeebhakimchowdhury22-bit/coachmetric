import { Shell } from '@/components/Shell'
import { cookies } from 'next/headers'
import { coachTabs } from '@/components/tabs'
import { loadCoach } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { brandStyle, businessIdentity } from '@/lib/app/brand'
import { unreadAlerts } from '@/lib/app/alert-data'
import { coachUnreadThreads } from '@/lib/app/message-data'
import { shellLogo } from '@/lib/app/logo-check'
import { Effects, BackToTop } from '@/components/Effects'

export const dynamic = 'force-dynamic'

export default async function CoachLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadCoach(ws)
  const uid = await currentUserId()
  // Counts for the sidebar badges. A failed count just shows no badge.
  const [me, queue, requests, skips, alerts, mine, messages, jar] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle(),
    supabase.rpc('review_queue', { ws, max_rows: 99 }),
    supabase.from('rights_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).in('status', ['open', 'in_progress']),
    supabase.from('checkin_skip_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('status', 'pending'),
    unreadAlerts(supabase, ws),
    supabase.rpc('my_memberships'),
    coachUnreadThreads(supabase, ws),
    cookies(),
  ])
  // Other workspaces this person belongs to, for the account menu's switcher (shown only when there are any).
  const memberships = ((mine.data ?? []) as { workspace_id: string; role: string }[]).filter((m) => m.role === 'owner' || m.role === 'client')
  const names = memberships.length > 1
    ? ((await supabase.from('workspaces').select('id, name, business_name').in('id', memberships.map((m) => m.workspace_id))).data ?? []) as { id: string; name: string; business_name: string | null }[]
    : []
  const workspaces = names.map((w) => {
    const m = memberships.find((x) => x.workspace_id === w.id)!
    return { id: w.id, name: `${w.business_name || w.name}${m.role === 'client' ? ' (as a client)' : ''}`, href: m.role === 'owner' ? `/coach/${w.id}` : `/c/${w.id}`, current: w.id === ws }
  })
  const t = jar.get('cm-theme')?.value
  const theme = t === 'light' || t === 'dark' ? t : 'system'
  const newItems = [
    { label: 'New message', href: `/coach/${ws}/messages/new`, icon: 'message' as const },
    { label: 'Invite a client', href: `/coach/${ws}/invite`, icon: 'userPlus' as const },
    { label: 'New programme', href: `/coach/${ws}/programmes/new`, icon: 'dumbbell' as const },
    { label: 'New exercise', href: `/coach/${ws}/exercises/new`, icon: 'activity' as const },
  ]
  const sections = coachTabs(ws, { reviews: queue.data?.length ?? 0, skips: skips.count ?? 0, requests: requests.count ?? 0, alerts, messages }, workspace.nutrition_on)
  return (
    <Shell wide ws={ws} theme={theme} workspaces={workspaces} newItems={newItems} title={businessIdentity(workspace)} brand={workspace.brand_on_dashboard ? brandStyle(workspace) : undefined}
      logo={workspace.brand_on_dashboard ? shellLogo(ws, workspace) : undefined}
      role="Coach, owner" person={me.data?.display_name ?? 'Coach'} sections={sections} alerts={{ href: `/coach/${ws}/alerts`, unread: alerts }}>
      {children}
      <BackToTop />
      <Effects scope="portal" />
    </Shell>
  )
}
