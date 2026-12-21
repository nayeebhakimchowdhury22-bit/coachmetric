import Link from 'next/link'
import { requireMotionAdmin } from '@/lib/app/motion-data'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

// Founder page: every coach, their plan and how many client places they use. Open invitations count,
// because the database counts them when a coach invites. No client names or health data here.
type Row = {
  workspace_id: string; business_name: string; owner_email: string | null; created_at: string; workspace_status: string
  plan: string | null; plan_name: string | null; subscription_status: string | null; places: number | null
  active_clients: number; open_invites: number; archived_clients: number; joined_7d: number; source: string
}
const VIEWS = [{ k: 'all', label: 'All coaches' }, { k: 'full', label: 'At limit' }, { k: 'near', label: 'Near limit' }] as const
type View = (typeof VIEWS)[number]['k']
const NEAR = 0.8

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })
const usage = (r: Row) => {
  const used = Number(r.active_clients) + Number(r.open_invites)
  const places = r.places ?? 0
  const state: 'full' | 'near' | 'ok' = places && used >= places ? 'full' : places && used / places >= NEAR ? 'near' : 'ok'
  return { used, places, state, pct: places ? Math.min(100, Math.round((used / places) * 100)) : 0 }
}

export default async function FounderCoaches({ searchParams }: { searchParams: Promise<{ v?: string; q?: string }> }) {
  const sp = await searchParams
  const view: View = VIEWS.some((x) => x.k === sp.v) ? (sp.v as View) : 'all'
  const q = (sp.q ?? '').trim().slice(0, 60).toLowerCase()
  const supabase = await requireMotionAdmin()
  const { data, error } = await supabase.rpc('founder_coaches')
  if (error) return <p role="alert" className="card">We couldn’t load coaches. Try again.</p>
  const all = ((data ?? []) as Row[]).map((r) => ({ ...r, u: usage(r) }))
  const count = (v: View) => v === 'all' ? all.length : all.filter((r) => r.u.state === v).length
  const rows = all
    .filter((r) => view === 'all' || r.u.state === view)
    .filter((r) => !q || r.business_name.toLowerCase().includes(q) || (r.owner_email ?? '').toLowerCase().includes(q))
    .sort((a, b) => b.u.pct - a.u.pct || b.u.used - a.u.used)
  const clients = all.reduce((n, r) => n + Number(r.active_clients), 0)
  const plans = new Map<string, number>()
  for (const r of all) plans.set(r.plan_name ?? 'No plan', (plans.get(r.plan_name ?? 'No plan') ?? 0) + 1)
  const href = (v: View) => `/admin/coaches?v=${v}${q ? `&q=${encodeURIComponent(q)}` : ''}`

  return (
    <>
      <PageHeader title="Coaches" sub="Every coach workspace, its plan and the client places it uses. Open invitations count towards the limit."
        actions={<Link className="btn secondary" href="/admin/motion">Exercise animations</Link>} />
      <div className="fcstats">
        <div className="card"><small>Coaches</small><b>{all.length}</b><span>{[...plans].map(([k, n]) => `${n} ${k}`).join(' · ')}</span></div>
        <div className="card"><small>Active clients</small><b>{clients}</b><span>across all coaches</span></div>
        <div className="card"><small>At their limit</small><b className={count('full') ? 'bad' : ''}>{count('full')}</b><span>can’t invite anyone else</span></div>
        <div className="card"><small>Near their limit</small><b className={count('near') ? 'warn' : ''}>{count('near')}</b><span>{Math.round(NEAR * 100)}% or more of places used</span></div>
      </div>
      <nav className="row tight" aria-label="Filter coaches">
        {VIEWS.map((v) => (
          <Link key={v.k} href={href(v.k)} className={`btn small ${v.k === view ? '' : 'secondary'}`} aria-current={v.k === view ? 'page' : undefined}>{v.label} ({count(v.k)})</Link>
        ))}
      </nav>
      <form className="row tight" role="search" action="/admin/coaches" style={{ margin: '12px 0' }}>
        <input type="hidden" name="v" value={view} />
        <label className="sr" htmlFor="cq">Search coaches</label>
        <input id="cq" name="q" type="search" defaultValue={sp.q ?? ''} placeholder="Business or email" />
        <button className="btn small secondary" type="submit">Search</button>
      </form>
      {!rows.length ? <p className="card">{all.length ? 'No coaches match.' : 'No coaches yet.'}</p> : (
        <section className="card fctable" tabIndex={0} aria-label="Coaches table">
          <table>
            <thead><tr><th scope="col">Coach</th><th scope="col">Plan</th><th scope="col">Places used</th><th scope="col">Clients</th><th scope="col">Open invites</th><th scope="col">New this week</th><th scope="col">Joined</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.workspace_id} className={`fc-${r.u.state}`}>
                  <th scope="row">{r.business_name}<br /><span className="small muted">{r.owner_email ?? 'No owner'}{r.workspace_status !== 'active' ? ` · ${r.workspace_status}` : ''}</span></th>
                  <td>{r.plan_name ?? 'None'}<br /><span className="small muted">{r.source === 'self' ? 'Joined themselves' : 'Added by you'}</span></td>
                  <td>
                    <span className="fcuse"><b>{r.u.used}</b> of {r.u.places || '?'}</span>
                    <span className="fcbar" aria-hidden="true"><i style={{ width: `${r.u.pct}%` }} /></span>
                    {r.u.state === 'full' ? <span className="pill bad">At limit</span> : r.u.state === 'near' ? <span className="pill warn">Near limit</span> : null}
                  </td>
                  <td>{r.active_clients}{Number(r.archived_clients) ? <span className="small muted"> (+{r.archived_clients} archived)</span> : null}</td>
                  <td>{r.open_invites}</td>
                  <td>{r.joined_7d}</td>
                  <td>{day(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}
