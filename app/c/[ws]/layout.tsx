import { Shell } from '@/components/Shell'
import { SignOut } from '@/components/SignOut'
import { clientTabs } from '@/components/tabs'
import { loadWorkspace } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export default async function ClientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadWorkspace(ws)
  const uid = await currentUserId()
  const { data: me } = await supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle()
  return (
    <Shell title={workspace.name} role="Client" person={me?.display_name ?? 'You'} sections={clientTabs(ws)} footer={<SignOut />}>
      {children}
    </Shell>
  )
}
