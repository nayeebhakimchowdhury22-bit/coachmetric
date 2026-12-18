import Link from 'next/link'
import { loadCoach, uuid } from '@/lib/app/context'

export const dynamic = 'force-dynamic'

const label = (d: string | null) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '–')
const PAGE = 20

type Row = { client_id: string; display_name: string; archived_at: string | null; last_entry: string | null; days_logged_7: number; last_checkin_week: string | null; awaiting_review: number; last_workout: string | null }

export default async function Clients({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ after?: string; name?: string; archived?: string; q?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase } = await loadCoach(ws)
  const archived = sp.archived === '1'
  const term = (sp.q ?? '').trim().slice(0, 80)
  if (term) {
    // Name search: % and _ are escaped so they match literally.
    const like = `%${term.replace(/[\\%_]/g, (m) => '\\' + m)}%`
    const found = await supabase.from('client_profiles').select('id, display_name, archived_at').eq('workspace_id', ws).ilike('display_name', like).order('display_name').limit(50)
    if (found.error) throw new Error('load_failed')
    return (
      <>
        <div className="spread"><h1>Clients</h1><Link className="btn small secondary" href={`/coach/${ws}/invite`}>Invite</Link></div>
        <form className="row" role="search" action={`/coach/${ws}/clients`} method="get" style={{ marginBottom: 12 }}>
          <input name="q" type="search" defaultValue={term} aria-label="Find a client" style={{ flex: 1 }} />
          <button className="btn small" type="submit">Search</button>
        </form>
        <p className="small"><Link href={`/coach/${ws}/clients`}>Clear search</Link></p>
        {!found.data.length ? <p className="empty card">No clients match "{term}".</p> : (
          <ul className="list">{found.data.map((c) => (
            <li key={c.id}><Link href={`/coach/${ws}/clients/${c.id}`}><strong>{c.display_name}</strong></Link>{c.archived_at ? <span className="pill grey">Archived</span> : null}</li>
          ))}</ul>
        )}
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
      <div className="spread"><h1>Clients</h1><Link className="btn small secondary" href={`/coach/${ws}/invite`}>Invite</Link></div>
      <form className="row" role="search" action={`/coach/${ws}/clients`} method="get" style={{ marginBottom: 12 }}>
        <input name="q" type="search" placeholder="Find a client by name" aria-label="Find a client" style={{ flex: 1 }} />
        <button className="btn small" type="submit">Search</button>
      </form>
      <p className="small">
        {archived ? <Link href={`/coach/${ws}/clients`}>Hide archived clients</Link> : <Link href={`/coach/${ws}/clients?archived=1`}>Show archived clients</Link>}
      </p>
      {!rows.length ? <p className="empty card">{after ? 'No more clients.' : 'No clients yet.'}</p> : (
        <ul className="list">
          {rows.map((c) => (
            <li key={c.client_id}>
              <span>
                <Link href={`/coach/${ws}/clients/${c.client_id}`}><strong>{c.display_name}</strong></Link>
                {c.archived_at ? <> <span className="pill grey">Archived</span></> : null}
                {c.awaiting_review ? <> <span className="pill">{c.awaiting_review} to review</span></> : null}
                <span className="small muted" style={{ display: 'block' }}>
                  Logged {c.days_logged_7}/7 days · last check-in {label(c.last_checkin_week)} · last workout {label(c.last_workout)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <nav className="spread" aria-label="Pages">
        {after ? <Link className="link" href={`/coach/${ws}/clients${archived ? '?archived=1' : ''}`}>← First page</Link> : <span />}
        {rows.length === PAGE ? <Link className="link" href={`${base}after=${last.client_id}&name=${encodeURIComponent(last.display_name)}`}>Next page →</Link> : null}
      </nav>
    </>
  )
}
