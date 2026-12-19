import { loadCoach } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { ProfileForm } from './ProfileForm'
import { BrandingForm } from './BrandingForm'
import { PreferencesForm } from './PreferencesForm'

export const dynamic = 'force-dynamic'

// CM19. Profile and preferences save when the coach presses Save; branding saves itself as it changes.
export default async function SettingsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadCoach(ws)
  const uid = await currentUserId()
  const [me, row, user] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle(),
    supabase.from('workspaces').select('invite_theme, invite_reply_to, brand_revision').eq('id', ws).single(),
    supabase.auth.getUser(),
  ])
  if (row.error) throw new Error('load_failed')
  const zones = Intl.supportedValuesOf('timeZone')
  if (!zones.includes(workspace.time_zone)) zones.unshift(workspace.time_zone)
  const coach = me.data?.display_name ?? 'Coach'
  return (
    <>
      <h1>Settings</h1>
      <p className="muted">Your name, how your business looks to clients, and workspace defaults.</p>

      <section className="card" aria-labelledby="s-profile">
        <h2 id="s-profile">Profile</h2>
        <ProfileForm ws={ws} zones={zones} workspaceName={workspace.name}
          initial={{ displayName: coach, businessName: workspace.business_name ?? '', timeZone: workspace.time_zone }} />
      </section>

      <section className="card" aria-labelledby="s-brand">
        <h2 id="s-brand">Branding</h2>
        <BrandingForm ws={ws} revision={row.data.brand_revision}
          business={workspace.business_name?.trim() || workspace.name}
          replyAddress={user.data.user?.email ?? null}
          initial={{
            brand_color: workspace.brand_color, dark_accent: workspace.dark_accent, brand_on_dashboard: workspace.brand_on_dashboard,
            invite_theme: row.data.invite_theme === 'plain' ? 'plain' : 'brand', invite_reply_to: row.data.invite_reply_to,
          }} />
      </section>

      <section className="card" aria-labelledby="s-prefs">
        <h2 id="s-prefs">Preferences</h2>
        <PreferencesForm ws={ws} units={workspace.units} />
      </section>
    </>
  )
}
