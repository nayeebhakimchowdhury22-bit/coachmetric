import Link from 'next/link'
import { loadCoach, uuid } from '@/lib/app/context'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { Icon } from '@/components/Icon'

export const dynamic = 'force-dynamic'

const label = (d: string | null) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '–')
const PAGE = 20

const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

type Row = { client_id: string; display_name: string; archived_at: string | null; last_entry: string | null; days_logged_7: number; last_checkin_week: string | null; awaiting_review: number; last_workout: string | null }

export default async function Clients({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ after?: string; name?: string; archived?: string; q?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase } = await loadCoach(ws)
  const archived = sp.archived === '1'
  const term = (sp.q ?? '').trim().slice(0, 80)
  const header = (
    <PageHeader title="Clients" sub="Everyone you coach, with how they've logged this week and what's waiting for you."
      actions={<Link className="btn" href={`/coach/${ws}/invite`}><Icon name="userPlus" size={18} /> Invite client</Link>} />
  )
  const searchBar = (
    <form className="filterbar" role="search" action={`/coach/${ws}/clients`} method="get">
      <div className="field grow">
        <label htmlFor="cl-q">Find a client</label>
        <span className="inputicon"><Icon name="search" size={16} /><input id="cl-q" name="q" type="search" defaultValue={term} placeholder="Search by name" aria-label="Find a client" maxLength={80} autoComplete="off" /></span>
      </div>
      <button className="btn secondary" type="submit">Search</button>
      {term ? <Link className="link clear" href={`/coach/${ws}/clients`}>Clear search</Link>
        : archived ? <Link className="link clear" href={`/coach/${ws}/clients`}>Hide archived clients</Link>
        : <Link className="link clear" href={`/coach/${ws}/clients?archived=1`}>Show archived clients</Link>}
    </form>
  )
  if (term) {
    // Name search: % and _ are escaped so they match literally.
    const like = `%${term.replace(/[\\%_]/g, (m) => '\\' + m)}%`
    const found = await supabase.from('client_profiles').select('id, display_name, archived_at').eq('workspace_id', ws).ilike('display_name', like).order('display_name').limit(50)
    if (found.error) throw new Error('load_failed')
    return (
      <>
        {header}
        {searchBar}
        <section className="card tablecard">
          {!found.data.length ? <EmptyState icon="search" title={`No clients match "${term}".`}><p>Check the spelling, or search archived clients too.</p></EmptyState> : (
            <table className="dtable">
              <thead><tr><th scope="col">Client</th><th scope="col">Status</th><th scope="col" className="actcell"><span className="sr">Action</span></th></tr></thead>
              <tbody>{found.data.map((c) => (
                <tr key={c.id}>
                  <td className="first"><span className="who"><span className="avatar" aria-hidden="true">{initials(c.display_name)}</span>
                    <Link href={`/coach/${ws}/clients/${c.id}`}><strong id={`n-${c.id}`}>{c.display_name}</strong></Link></span></td>
                  <td data-label="Status">{c.archived_at ? <span className="sbadge muted">Archived</span> : <span className="sbadge reviewed">Active</span>}</td>
                  <td className="actcell"><Link className="btn small secondary" href={`/coach/${ws}/clients/${c.id}`} aria-describedby={`n-${c.id}`}>Open</Link></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </section>
      </>
    )
  }
  const after = sp.after && uuid.safeParse(sp.after).success && sp.name ? { id: sp.after, name: sp.name.slice(0, 80) } : null
  const { data, error } = await supabase.rpc('coach_client_list', { ws, include_archived: archived, after_name: after?.name ?? null, after_id: after?.id ?? null, page_size: PAGE })
  if (error) throw new Error('load_failed')
  const rows = data as Row[]
  const last = rows[rows.length - 1]
  const base = `/coach/${ws}/clients${archived ? '?archived=1&' : '?'}`

  return (
    <>
      {header}
      {searchBar}
      <section className="card tablecard" aria-label={archived ? 'All clients, including archived' : 'Active clients'}>
        {!rows.length ? (after ? <EmptyState title="No more clients" action={<Link className="btn secondary" href={`/coach/${ws}/clients${archived ? '?archived=1' : ''}`}>Back to the first page</Link>} />
          : <EmptyState icon="users" title="No clients yet" action={<Link className="btn" href={`/coach/${ws}/invite`}><Icon name="userPlus" size={18} /> Invite your first client</Link>}>
              <p>Invite a client by email. Once they join, their logging, check-ins and workouts show here.</p></EmptyState>) : (
          <table className="dtable">
            <thead><tr><th scope="col">Client</th><th scope="col">Logged, last 7 days</th><th scope="col">Last check-in</th><th scope="col">Waiting for you</th><th scope="col">Last workout</th><th scope="col" className="actcell"><span className="sr">Action</span></th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.client_id}>
                <td className="first"><span className="who"><span className="avatar" aria-hidden="true">{initials(c.display_name)}</span>
                  <Link href={`/coach/${ws}/clients/${c.client_id}`}><strong id={`n-${c.client_id}`}>{c.display_name}</strong>
                    <span className="small">{c.last_entry ? `Last entry ${label(c.last_entry)}` : 'No entries yet'}</span></Link>
                  {c.archived_at ? <span className="sbadge muted">Archived</span> : null}</span></td>
                <td data-label="Logged, last 7 days"><span className="loggedbar" aria-hidden="true"><i style={{ width: `${(c.days_logged_7 / 7) * 100}%` }} /></span>{c.days_logged_7}/7 days</td>
                <td data-label="Last check-in">{c.last_checkin_week ? `Week of ${label(c.last_checkin_week)}` : 'None yet'}</td>
                <td data-label="Waiting for you">{c.awaiting_review ? <span className="sbadge pending">{c.awaiting_review} to review</span> : <span className="muted">Nothing</span>}</td>
                <td data-label="Last workout">{label(c.last_workout)}</td>
                <td className="actcell"><Link className="btn small secondary" href={`/coach/${ws}/clients/${c.client_id}`} aria-describedby={`n-${c.client_id}`}>Open</Link></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <nav className="spread" aria-label="Pages">
        {after ? <Link className="link" href={`/coach/${ws}/clients${archived ? '?archived=1' : ''}`}>← First page</Link> : <span />}
        {rows.length === PAGE ? <Link className="link" href={`${base}after=${last.client_id}&name=${encodeURIComponent(last.display_name)}`}>Next page →</Link> : null}
      </nav>
    </>
  )
}
