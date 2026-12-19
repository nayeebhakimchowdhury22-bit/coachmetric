import { Shell } from '@/components/Shell'
import { SignOut } from '@/components/SignOut'
import { coachTabs } from '@/components/tabs'
import { loadCoach } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { brandStyle, businessIdentity } from '@/lib/app/brand'
import { unreadAlerts } from '@/lib/app/alert-data'

export const dynamic = 'force-dynamic'

export default async function CoachLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadCoach(ws)
  const uid = await currentUserId()
  // Counts for the sidebar badges. A failed count just shows no badge.
  const [me, queue, requests, imports, skips, alerts] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle(),
    supabase.rpc('review_queue', { ws, max_rows: 99 }),
    supabase.from('rights_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).in('status', ['open', 'in_progress']),
    supabase.rpc('imports_on'),
    supabase.from('checkin_skip_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('status', 'pending'),
    unreadAlerts(supabase, ws),
  ])
  const sections = coachTabs(ws, { reviews: queue.data?.length ?? 0, skips: skips.count ?? 0, requests: requests.count ?? 0, imports: imports.data === true, alerts })
  return (
    <Shell title={businessIdentity(workspace)} brand={workspace.brand_on_dashboard ? brandStyle(workspace) : undefined} role="Coach, owner" person={me.data?.display_name ?? 'Coach'} sections={sections} footer={<SignOut />} search={{ action: `/coach/${ws}/clients`, label: 'Find a client' }} alerts={{ href: `/coach/${ws}/alerts`, unread: alerts }}>
      {children}
    </Shell>
  )
}
