import { loadCoach } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { ProfileForm } from './ProfileForm'
import { BrandingForm } from './BrandingForm'
import { LogoForm } from './LogoForm'
import { brandAssetPath } from '@/lib/app/logo-check'
import { PreferencesForm } from './PreferencesForm'
import { EmailReminders } from '@/components/EmailReminders'
import { MessageSettingsForm } from './MessageSettingsForm'
import Link from 'next/link'
import { isMotionAdmin } from '@/lib/app/motion-data'

export const dynamic = 'force-dynamic'

// CM19. Profile and preferences save when the coach presses Save; branding saves itself as it changes.
export default async function SettingsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, workspace } = await loadCoach(ws)
  const uid = await currentUserId()
  const [me, row, user, reminders, founder] = await Promise.all([
    supabase.from('profiles').select('display_name').eq('user_id', uid!).maybeSingle(),
    supabase.from('workspaces').select('invite_theme, invite_reply_to, brand_revision, message_hours, reply_hours').eq('id', ws).single(),
    supabase.auth.getUser(),
    supabase.rpc('my_email_reminders'),
    isMotionAdmin(supabase),
  ])
  if (row.error) throw new Error('load_failed')
  const zones = Intl.supportedValuesOf('timeZone')
  if (!zones.includes(workspace.time_zone)) zones.unshift(workspace.time_zone)
  const coach = me.data?.display_name ?? 'Coach'
  return (
    <>
      {founder ? (
        <section className="card row" aria-label="Founder tools" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <span><b>Founder tools</b><br /><span className="small muted">Only platform admins see this.</span></span>
          <span className="row tight"><Link className="btn small" href="/admin/coaches">Coaches and plans</Link><Link className="btn small secondary" href="/admin/motion">Exercise animations</Link></span>
        </section>
      ) : null}
      <div className="settingsgrid">
      <section className="card" aria-labelledby="s-profile">
        <h2 id="s-profile" className="sechead">Profile</h2>
        <p className="small muted">Your name and business as clients see them, and the time zone for due dates.</p>
        <ProfileForm ws={ws} zones={zones} workspaceName={workspace.name}
          initial={{ displayName: coach, businessName: workspace.business_name ?? '', timeZone: workspace.time_zone }} />
      </section>

      <div className="stack">
        <section className="card" aria-labelledby="s-prefs">
          <h2 id="s-prefs" className="sechead">Preferences</h2>
          <PreferencesForm ws={ws} units={workspace.units} />
        </section>
        <section className="card" aria-labelledby="s-email">
          <h2 id="s-email" className="sechead">Emails to you</h2>
          <EmailReminders plain initial={reminders.data !== false} label="Missed check-in alerts"
            hint="One email on Wednesday if any client hasn't sent last week's check-in. It never names the client." />
        </section>
        <section className="card" aria-labelledby="s-msg">
          <h2 id="s-msg" className="sechead">Messages</h2>
          <MessageSettingsForm ws={ws} hours={row.data.message_hours ?? ''} reply={row.data.reply_hours ?? null} />
        </section>
      </div>

      <section className="card span2" aria-labelledby="s-logo">
        <h2 id="s-logo" className="sechead">Logo and app icon</h2>
        <LogoForm ws={ws}
          logo={workspace.logo_version ? brandAssetPath(ws, workspace.logo_version, 'logo') : null}
          icon={workspace.logo_version ? brandAssetPath(ws, workspace.logo_version, '192') : null} />
      </section>

      <section className="card span2" aria-labelledby="s-brand">
        <h2 id="s-brand" className="sechead">Branding</h2>
        <BrandingForm ws={ws} revision={row.data.brand_revision}
          logo={workspace.logo_version ? brandAssetPath(ws, workspace.logo_version, 'logo') : null}
          business={workspace.business_name?.trim() || workspace.name}
          replyAddress={user.data.user?.email ?? null}
          initial={{
            brand_color: workspace.brand_color, dark_accent: workspace.dark_accent, brand_on_dashboard: workspace.brand_on_dashboard,
            invite_theme: row.data.invite_theme === 'plain' ? 'plain' : 'brand', invite_reply_to: row.data.invite_reply_to,
          }} />
      </section>

      </div>
    </>
  )
}
