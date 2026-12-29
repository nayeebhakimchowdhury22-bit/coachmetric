import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { loadClientRow, type ProfileClient } from '@/lib/app/client-profile'
import { dayName } from '@/lib/app/checkin-day'
import { statusOf } from '@/lib/app/directory'
import { Icon } from '@/components/Icon'
import { Logged, NextCheckin, Rate, initials, since } from '@/components/clients/bits'
import { OverviewTab } from './tabs/Overview'
import { ProgressTab } from './tabs/Progress'
import { CheckinsTab } from './tabs/Checkins'
import { TrainingTab } from './tabs/Training'
import { HabitsTab } from './tabs/Habits'
import { GoalsTab } from './tabs/Goals'
import { AccountTab } from './tabs/Account'
import { WearablesTab } from './tabs/Wearables'
import { NutritionTab } from './tabs/Nutrition'
import type { Ctx } from './tabs/ctx'

export const dynamic = 'force-dynamic'

const TABS = [
  { k: 'overview', label: 'Overview' }, { k: 'progress', label: 'Progress' }, { k: 'checkins', label: 'Check-ins' }, { k: 'training', label: 'Training' },
  { k: 'habits', label: 'Habits' }, { k: 'nutrition', label: 'Nutrition' }, { k: 'wearables', label: 'Wearable analytics' }, { k: 'goals', label: 'Goals and targets' }, { k: 'account', label: 'Account' },
] as const
type Tab = (typeof TABS)[number]['k']
const long = (iso: string, tz: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz })

// Client profile: who they are and how they're doing at a glance, then one tab per area of coaching.
// Each tab loads only its own data. Every control from the earlier single page is kept in a tab.
export default async function ClientDetail({ params, searchParams }: { params: Promise<{ ws: string; id: string }>; searchParams: Promise<{ tab?: string; range?: string; a?: string; b?: string; pose?: string; wfrom?: string; wto?: string }> }) {
  const { ws, id } = await params
  const sp = await searchParams
  if (!uuid.safeParse(id).success) notFound()
  const { supabase, workspace, today } = await loadCoach(ws)
  const { data } = await supabase.from('client_profiles').select('id, display_name, archived_at, created_at, checkin_day').eq('workspace_id', ws).eq('id', id).maybeSingle()
  if (!data) notFound()
  const client = data as ProfileClient
  const tabs = TABS.filter((t) => workspace.nutrition_on || t.k !== 'nutrition')
  const tab: Tab = tabs.some((t) => t.k === sp.tab) ? sp.tab as Tab : 'overview'
  const row = await loadClientRow(supabase, ws, client, today, workspace.time_zone)
  const st = statusOf(row.status)
  const ctx: Ctx = { supabase, ws, id, client, row, today, units: workspace.units, tz: workspace.time_zone, range: sp.range, nutrition: workspace.nutrition_on, wfrom: sp.wfrom, wto: sp.wto, photo: { a: sp.a, b: sp.b, pose: sp.pose } }
  const base = `/coach/${ws}/clients/${id}`

  return (
    <div className="profile">
      <header className="pagehead">
        <nav className="crumbs" aria-label="Breadcrumb"><ol><li><Link href={`/coach/${ws}/clients`}>Clients</Link></li><li aria-current="page" className="sr">{client.display_name}</li></ol></nav>
        <div className="pagerow">
          <div className="pagetext profhead">
            <span className="avatar lg" aria-hidden="true">{initials(client.display_name)}</span>
            <div>
              <div className="pagetitle"><h1>{client.display_name}</h1><span className={`sbadge ${st.tone}`} title={st.define}>{st.label}</span></div>
              <p>{row.goalLabel} · {row.programme ? row.programme.name : 'No programme'} · With you since {long(client.created_at, workspace.time_zone)}</p>
            </div>
          </div>
          <div className="pageacts noprint">
            {row.checkinId ? <Link className="btn" href={`/coach/${ws}/review/${row.checkinId}`}><Icon name="check" size={15} /> Review check-in</Link> : null}
            {!client.archived_at && !row.programme ? <Link className="btn secondary" href={`${base}?tab=training#programme`}>Assign programme</Link> : null}
            {!client.archived_at ? <Link className="btn secondary" href={`/coach/${ws}/messages/${id}`}><Icon name="message" size={15} /> Message</Link> : null}
            <Link className="btn secondary" href={`${base}/report`}><Icon name="printer" size={15} /> Print report</Link>
          </div>
        </div>
      </header>
      {client.archived_at ? <p className="card notice">Archived on {long(client.archived_at, workspace.time_zone)}. They can read their history but can’t add to it.</p> : null}

      <dl className="factstrip" aria-label="At a glance">
        <div><dt>Check-in day</dt><dd><Link href={`${base}?tab=account#checkin-day`} title="Change the check-in day">{dayName(client.checkin_day)}</Link></dd></div>
        <div><dt>Next check-in</dt><dd><NextCheckin next={row.next} /></dd></div>
        <div><dt><abbr title="Weekly check-ins sent over the last 4 full weeks with you; approved skips are left out">Check-ins, 4 wks</abbr></dt><dd><Rate rate={row.rate} /></dd></div>
        <div><dt><abbr title="Days with something logged, last 7 days">Logged, 7 days</abbr></dt><dd><Logged n={row.daysLogged7} /></dd></div>
        <div><dt>Last logged</dt><dd>{since(row.lastLogged, today)}</dd></div>
        <div><dt>Last check-in</dt><dd>{row.lastCheckinWeek ? `Week of ${new Date(row.lastCheckinWeek + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : 'None yet'}</dd></div>
        <div><dt>Starting answers</dt><dd>{row.intake ? 'Answered' : <span className="muted">Not yet</span>}</dd></div>
      </dl>

      <nav className="subnav proftabs noprint" aria-label="Client sections">
        {tabs.map((t) => <Link key={t.k} href={t.k === 'overview' ? base : `${base}?tab=${t.k}`} aria-current={tab === t.k ? 'page' : undefined}>{t.label}</Link>)}
      </nav>

      {tab === 'overview' ? <OverviewTab {...ctx} />
        : tab === 'progress' ? <ProgressTab {...ctx} />
        : tab === 'checkins' ? <CheckinsTab {...ctx} />
        : tab === 'training' ? <TrainingTab {...ctx} />
        : tab === 'habits' ? <HabitsTab {...ctx} />
        : tab === 'nutrition' ? <NutritionTab {...ctx} />
        : tab === 'wearables' ? <WearablesTab {...ctx} />
        : tab === 'goals' ? <GoalsTab {...ctx} />
        : <AccountTab {...ctx} />}
    </div>
  )
}
