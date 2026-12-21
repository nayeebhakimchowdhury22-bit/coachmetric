import Link from 'next/link'
import { loadCoach, uuid } from '@/lib/app/context'
import { currentUserId } from '@/lib/supabase/server'
import { loadDirectory } from '@/lib/app/directory-data'
import { VIEWS, SORTS, GROUPS, GOALS, statusOf, filterRows, sortRows, counts, viewCounts, viewOf, pickView, neighbours, groupKey, type ViewKey, type Sort, type Group, type DirRow, type Filters } from '@/lib/app/directory'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { Icon } from '@/components/Icon'
import { SubmitOnChange } from '@/components/SubmitOnChange'
import { ClientPreview } from '@/components/clients/ClientPreview'
import { PreviewCheckins } from '@/components/clients/PreviewCheckins'
import { ClientsTable } from '@/components/clients/ClientsTable'
import { RowKeys } from '@/components/clients/RowKeys'
import { Logged, NextCheckin, Rate, initials, short, since } from '@/components/clients/bits'
import { aiOn } from '@/lib/ai/server'
import { AskBox } from '@/components/ai/AskBox'
import '@/app/ai.css'

export const dynamic = 'force-dynamic'

const PAGE = 50
const EMPTY: Record<ViewKey, string> = { all: 'No active clients', feedback: 'Nothing waiting for feedback', due: 'No check-ins due', needsyou: 'Nobody needs you right now', attention: 'Nobody needs attention',
  new: 'No new clients', ontrack: 'Nobody on track yet', noprog: 'Every client has a programme', nointake: 'Everyone has answered the starting questions', archived: 'No archived clients' }
type Search = { q?: string; view?: string; status?: string; goal?: string; programme?: string; sort?: string; group?: string; layout?: string; page?: string; preview?: string; archived?: string; from?: string }

// Clients (Attio-style): saved views over the whole roster, search, filters, sort and grouping in one
// compact toolbar, a table whose columns each coach can show, order and size, and a preview beside the
// list that steps through the same filtered list and can reply to a waiting check-in in place. Every
// choice lives in the URL, so closing a preview or the profile brings back the same list.
export default async function Clients({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<Search> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase, workspace, today } = await loadCoach(ws)
  const [{ rows, programmes }, userId, ai] = await Promise.all([loadDirectory(supabase, ws, today, workspace.time_zone), currentUserId(), aiOn(supabase, ws)])

  const f: Filters = {
    q: (sp.q ?? '').trim().slice(0, 80), view: pickView(sp.view, sp.status, sp.archived),
    goal: sp.goal && GOALS[sp.goal] ? sp.goal : '',
    programme: sp.programme === 'none' || (sp.programme && uuid.safeParse(sp.programme).success) ? sp.programme : '',
    sort: SORTS.some((s) => s.k === sp.sort) ? sp.sort as Sort : 'name',
    group: GROUPS.some((g) => g.k === sp.group) ? sp.group as Group : 'none',
  }
  // ?view=cards was the old layout switch.
  const layout = sp.layout === 'cards' || sp.view === 'cards' ? 'cards' : 'table'
  const fromToday = sp.from === 'today'
  const tally = viewCounts(filterRows(rows, { ...f, view: 'all' }).concat(filterRows(rows, { ...f, view: 'archived' })))
  const found = sortRows(filterRows(rows, f), f.sort, f.group)
  const pages = Math.max(1, Math.ceil(found.length / PAGE))
  const page = Math.min(pages, Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1))
  const shown = found.slice((page - 1) * PAGE, page * PAGE)
  const groupSize = new Map<string, number>()
  if (f.group !== 'none') for (const r of found) { const k = groupKey(r, f.group).key; groupSize.set(k, (groupSize.get(k) ?? 0) + 1) }

  // Links keep every other choice; changing a filter goes back to page 1.
  const params_ = (o: Partial<Record<keyof Search, string | null>>) => {
    const cur: Record<string, string> = { q: f.q, view: f.view === 'all' ? '' : f.view, goal: f.goal, programme: f.programme,
      sort: f.sort === 'name' ? '' : f.sort, group: f.group === 'none' ? '' : f.group, layout: layout === 'table' ? '' : layout, page: page > 1 ? String(page) : '',
      from: fromToday ? 'today' : '', preview: '' }
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...cur, ...o })) if (v) p.set(k, v)
    return p.toString()
  }
  const href = (o: Partial<Record<keyof Search, string | null>>) => { const s = params_(o); return `/coach/${ws}/clients${s ? `?${s}` : ''}` }
  const previewRow = sp.preview && uuid.safeParse(sp.preview).success ? rows.find((r) => r.id === sp.preview) ?? null : null
  // Previous / next run over the whole filtered list (every page), and keep the page the row is on.
  const pvHref = (id: string) => { const at = found.findIndex((r) => r.id === id); const pg = at < 0 ? page : Math.floor(at / PAGE) + 1
    return href({ preview: id, page: pg > 1 ? String(pg) : '' }) }
  const nb = previewRow ? neighbours(found, previewRow.id) : null
  const nameOf = (id: string | null) => (id ? rows.find((r) => r.id === id)?.name ?? null : null)
  // After a reply is sent the client leaves "Awaiting feedback", so the next one is the row after it.
  const nextUp = nb?.next ? { href: pvHref(nb.next), name: nameOf(nb.next)! } : null
  const filtered = !!(f.q || f.goal || f.programme)
  const totals = counts(rows)
  const activeCount = totals.all
  const v = viewOf(f.view)

  const header = (
    <PageHeader title="Clients" sub={`${activeCount} active${totals.archived ? ` · ${totals.archived} archived` : ''}`}
      actions={<Link className="btn" href={`/coach/${ws}/invite`}><Icon name="userPlus" size={15} /> Invite client</Link>} />
  )

  if (!rows.length) {
    return (
      <>
        {header}
        <section className="card">
          <EmptyState photo="together" icon="users" title="No clients yet" action={<Link className="btn" href={`/coach/${ws}/invite`}><Icon name="userPlus" size={15} /> Invite your first client</Link>}>
            <p>Once a client accepts an invitation, their logging, check-ins and workouts show here.</p>
          </EmptyState>
        </section>
      </>
    )
  }

  const views = VIEWS.filter((x) => x.main || x.k === f.view)
  const Status = ({ r }: { r: DirRow }) => {
    const s = statusOf(r.status)
    return <span className={`sbadge ${s.tone}`} title={s.define}>{s.label}</span>
  }
  const Actions = ({ r }: { r: DirRow }) => (
    <span className="rowacts">
      {r.checkinId ? <Link className="btn small" href={href({ preview: r.id })} scroll={false} aria-describedby={`n-${r.id}`}>Review</Link> : null}
      <Link className="iconbtn" id={`pv-${r.id}`} data-preview href={href({ preview: r.id })} scroll={false}
        aria-label={`Preview ${r.name}`} title="Preview (P)"><Icon name="panel" size={16} /></Link>
    </span>
  )

  return (
    <div className="dirpage">
      {header}
      {fromToday ? (
        <p className="fromtoday small"><Link href={`/coach/${ws}`}><Icon name="arrowLeft" size={13} /> Back to Today</Link>
          <span className="muted">Showing <strong>{v.label}</strong>, opened from Today</span></p>
      ) : null}
      <nav className="stabs" aria-label="Saved views">
        {views.map((t) => (
          <Link key={t.k} href={href({ view: t.k === 'all' ? '' : t.k, page: '' })} aria-current={f.view === t.k ? 'page' : undefined} title={t.define}>
            {t.label}<span className="tcount">{tally[t.k]}</span>
          </Link>
        ))}
      </nav>

      <form className="filterbar dirbar" role="search" action={`/coach/${ws}/clients`} method="get">
        {f.view !== 'all' ? <input type="hidden" name="view" value={f.view} /> : null}
        {layout === 'cards' ? <input type="hidden" name="layout" value="cards" /> : null}
        {fromToday ? <input type="hidden" name="from" value="today" /> : null}
        <div className="field grow">
          <label htmlFor="cl-q">Find a client</label>
          <span className="inputicon"><Icon name="search" size={15} /><input id="cl-q" name="q" type="search" defaultValue={f.q} placeholder="Search by name" maxLength={80} autoComplete="off" /></span>
        </div>
        <div className="field">
          <label htmlFor="cl-goal">Goal</label>
          <select id="cl-goal" name="goal" defaultValue={f.goal}>
            <option value="">All goals</option>
            {Object.entries(GOALS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="cl-prog">Programme</label>
          <select id="cl-prog" name="programme" defaultValue={f.programme}>
            <option value="">All programmes</option>
            <option value="none">No programme</option>
            {programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="cl-sort">Sort</label>
          <select id="cl-sort" name="sort" defaultValue={f.sort}>{SORTS.map((s) => <option key={s.k} value={s.k}>{s.label}</option>)}</select>
        </div>
        <div className="field">
          <label htmlFor="cl-group">Group</label>
          <select id="cl-group" name="group" defaultValue={f.group}>{GROUPS.map((g) => <option key={g.k} value={g.k}>{g.label}</option>)}</select>
        </div>
        <button className="btn secondary" type="submit">Apply</button>
        <SubmitOnChange />
        <span className="viewseg" role="group" aria-label="Layout">
          <Link href={href({ layout: '' })} aria-current={layout === 'table' ? 'true' : undefined} aria-label="Table" title="Table"><Icon name="list" size={16} /></Link>
          <Link href={href({ layout: 'cards' })} aria-current={layout === 'cards' ? 'true' : undefined} aria-label="Cards" title="Cards"><Icon name="grid" size={16} /></Link>
        </span>
      </form>

      {ai ? (
        <details className="aisrc aiaskall" key={`${ws}:${userId}`}>
          <summary>Ask about my clients</summary>
          <AskBox ws={ws} clientId={null} contextKey={`${ws}:${userId}`} label="Ask about my clients"
            scopeText={`Answers cover the ${activeCount} active client${activeCount === 1 ? '' : 's'} you coach. The ${v.label} view${filtered ? ' and the filters above are' : ' is'} not applied to answers; a result that matches a saved view links to it.`}
            placeholder="For example: which clients still need my feedback?"
            examples={['Which clients still need my feedback?', 'Who completed fewer than 70% of their planned workouts in the last 14 days?', 'Which programmes finish in the next 10 days?']} />
        </details>
      ) : null}

      {filtered ? (
        <p className="filtersum small muted">{found.length} of {viewCounts(rows)[f.view]} {found.length === 1 ? 'client matches' : 'clients match'}. <Link href={href({ q: '', goal: '', programme: '', page: '' })}>Clear filters</Link></p>
      ) : null}

      {!found.length ? (
        <section className="card">
          {filtered ? <EmptyState icon="search" title="No clients match these filters" action={<Link className="btn secondary" href={href({ q: '', goal: '', programme: '', page: '' })}>Clear filters</Link>} />
            : f.view === 'all' ? <EmptyState icon="users" title="No active clients"><p>Every client is archived. Invite someone new, or see them in the Archived view.</p></EmptyState>
            : <EmptyState icon="users" title={EMPTY[f.view]}><p>{v.define}</p></EmptyState>}
        </section>
      ) : layout === 'table' ? (
        <ClientsTable ws={ws} userId={userId ?? 'me'} today={today} grouped={f.group !== 'none'} previewId={previewRow?.id ?? null} query={params_({})}
          caption={`Clients, ${v.label.toLowerCase()}, sorted by ${SORTS.find((x) => x.k === f.sort)!.label.toLowerCase()}`}
          groups={groups(shown, f.group).map((g) => ({ ...g, count: groupSize.get(g.key) ?? g.rows.length }))} />
      ) : (
        <div id="dir">
          {groups(shown, f.group).map((g) => (
            <section key={g.key} aria-label={g.label || 'Clients'}>
              {f.group !== 'none' ? <h2 className="grouphead">{g.label} <span className="tcount">{groupSize.get(g.key)}</span></h2> : null}
              <ul className="clientcards">{g.rows.map((r) => (
                <li key={r.id} className="clientcard card" data-row aria-current={previewRow?.id === r.id ? 'true' : undefined}>
                  <div className="cchead">
                    <span className="avatar" aria-hidden="true">{initials(r.name)}</span>
                    <Link href={`/coach/${ws}/clients/${r.id}`} data-primary className="ccname"><strong id={`n-${r.id}`}>{r.name}</strong>
                      <span className="small muted">{r.goalLabel}{r.programme ? ` · ${r.programme.name}` : ''}</span></Link>
                  </div>
                  <div className="ccstatus"><Status r={r} />{r.reasons[0] && r.status !== 'ontrack' ? <span className="small muted">{r.reasons[0].text}</span> : null}</div>
                  <dl className="ccfacts">
                    <div><dt>Logged, 7 days</dt><dd><Logged n={r.daysLogged7} /></dd></div>
                    <div><dt>Check-ins, 4 wks</dt><dd><Rate rate={r.rate} /></dd></div>
                    <div><dt>Last logged</dt><dd>{since(r.lastLogged, today)}</dd></div>
                    <div><dt>Next check-in</dt><dd><NextCheckin next={r.next} /></dd></div>
                  </dl>
                  <div className="ccfoot">
                    <span className="small muted">With you since {short(r.joined)}</span>
                    <Actions r={r} />
                  </div>
                </li>
              ))}</ul>
            </section>
          ))}
        </div>
      )}

      {found.length > PAGE ? (
        <nav className="pager" aria-label="Pages">
          <span className="small muted">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, found.length)} of {found.length}</span>
          {page > 1 ? <Link className="btn small secondary" href={href({ page: page - 1 > 1 ? String(page - 1) : '' })}><Icon name="arrowLeft" size={14} /> Previous</Link> : null}
          {page < pages ? <Link className="btn small secondary" href={href({ page: String(page + 1) })}>Next <Icon name="arrowRight" size={14} /></Link> : null}
        </nav>
      ) : null}
      <p className="keyhint small muted" aria-hidden="true"><kbd>J</kbd> <kbd>K</kbd> move · <kbd>Enter</kbd> open · <kbd>P</kbd> preview</p>
      <RowKeys within="#dir" />

      {previewRow ? (
        <ClientPreview supabase={supabase} ws={ws} row={previewRow} today={today} units={workspace.units} closeHref={href({ preview: '' })} ai={!!ai}
          nav={nb && nb.at >= 0 ? { prevHref: nb.prev ? pvHref(nb.prev) : null, nextHref: nb.next ? pvHref(nb.next) : null, prevName: nameOf(nb.prev), nextName: nameOf(nb.next), at: nb.at, total: found.length, view: v.label } : undefined}>
          <PreviewCheckins supabase={supabase} ws={ws} clientId={previewRow.id} clientName={previewRow.name} today={today} waitingId={previewRow.checkinId}
            next={nextUp} doneHref={href({ preview: '' })} ai={!!ai} />
        </ClientPreview>
      ) : null}
    </div>
  )
}

function groups(rows: DirRow[], g: Group): { key: string; label: string; rows: DirRow[] }[] {
  if (g === 'none') return [{ key: 'all', label: '', rows }]
  const out: { key: string; label: string; rows: DirRow[] }[] = []
  for (const r of rows) {
    const k = groupKey(r, g)
    if (out[out.length - 1]?.key !== k.key) out.push({ ...k, rows: [] })
    out[out.length - 1]!.rows.push(r)
  }
  return out
}
