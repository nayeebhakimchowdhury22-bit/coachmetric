import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { Icon } from '@/components/Icon'
import { KINDS, KIND_ORDER, answerSummary, audienceText, countsFor, eventWhen, excerpt, isKind, sortFeed, type BoardItem } from '@/lib/app/board'
import { ITEM_COLS, loadCounts } from '@/lib/app/board-data'
import { NewItemMenu } from './NewItemMenu'

export const dynamic = 'force-dynamic'

const VIEWS = [
  { key: 'live', label: 'Live', status: 'published' },
  { key: 'drafts', label: 'Drafts', status: 'draft' },
  { key: 'archived', label: 'Archived', status: 'archived' },
] as const
type View = (typeof VIEWS)[number]['key']
const day = (iso: string, tz: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso))

// CM17 the coach's noticeboard: what is live, drafts and the archive, with answer counts and who each item is for.
export default async function Board({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ view?: string; kind?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const view: View = VIEWS.some((v) => v.key === sp.view) ? (sp.view as View) : 'live'
  const kind = isKind(sp.kind) ? sp.kind : null
  const { supabase, workspace } = await loadCoach(ws)
  const tz = workspace.time_zone
  const [items, recips] = await Promise.all([
    supabase.from('board_items').select(ITEM_COLS).eq('workspace_id', ws).order('updated_at', { ascending: false }).limit(500),
    supabase.from('board_recipients').select('item_id').eq('workspace_id', ws).limit(20000),
  ])
  if (items.error) throw new Error('load_failed')
  const all = (items.data ?? []) as unknown as BoardItem[]
  const chosen = new Map<string, number>()
  for (const r of recips.data ?? []) chosen.set(r.item_id as string, (chosen.get(r.item_id as string) ?? 0) + 1)
  const status = VIEWS.find((v) => v.key === view)!.status
  const inView = all.filter((i) => i.status === status)
  const rows = sortFeed(inView.filter((i) => !kind || i.kind === kind))
  const counts = await loadCounts(supabase, ws, rows.filter((r) => r.kind === 'poll' || r.kind === 'event').map((r) => r.id))
  const n = (s: string) => all.filter((i) => i.status === s).length
  const href = (v: View, k: string | null = kind) => `/coach/${ws}/board?view=${v}${k ? `&kind=${k}` : ''}`
  const live = n('published')

  return (
    <>
      <PageHeader title="Noticeboard" sub={all.length ? `${live} live · ${n('draft')} ${n('draft') === 1 ? 'draft' : 'drafts'}` : 'Updates, guides, events and polls for your clients'}
        actions={<>
          <Link className="btn secondary" href={`/coach/${ws}/board/preview`}><Icon name="eye" size={16} />Preview as a new client</Link>
          <NewItemMenu ws={ws} />
        </>} />

      <nav className="stabs" aria-label="Noticeboard status">
        {VIEWS.map((v) => (
          <Link key={v.key} href={href(v.key)} aria-current={view === v.key ? 'page' : undefined}>
            {v.label}<span className="tcount">{n(v.status)}</span>
          </Link>
        ))}
      </nav>

      {inView.length ? (
        <nav className="segl bkindseg" aria-label="Type">
          <Link href={href(view, null)} aria-current={!kind ? 'page' : undefined}>All</Link>
          {KIND_ORDER.map((k) => <Link key={k} href={href(view, k)} aria-current={kind === k ? 'page' : undefined}>{KINDS[k].plural}</Link>)}
        </nav>
      ) : null}

      <section className="card tablecard" aria-label={VIEWS.find((v) => v.key === view)!.label}>
        {!rows.length ? (
          view === 'live' && !all.length ? (
            <EmptyState photo="group" icon="megaphone" title="Nothing on the board yet" action={<NewItemMenu ws={ws} />}>
              <p>Post an update, keep a guide clients can come back to, set up an event they can reply to, or ask a quick poll. Everyone includes clients who join later.</p>
            </EmptyState>
          ) : <EmptyState icon="inbox" title={kind ? `No ${KINDS[kind].plural.toLowerCase()} here` : view === 'drafts' ? 'No drafts' : view === 'archived' ? 'Nothing archived' : 'Nothing live'}>
            <p>{view === 'archived' ? 'Archived items are hidden from clients. Their answers are kept.' : view === 'drafts' ? 'Drafts are only visible to you until you publish them.' : 'Publish a draft to show it to clients.'}</p>
          </EmptyState>
        ) : (
          <table className="dtable boardtable">
            <caption className="sr">{VIEWS.find((v) => v.key === view)!.label} noticeboard items</caption>
            <thead><tr><th scope="col">Item</th><th scope="col">Type</th><th scope="col">For</th><th scope="col">Answers</th><th scope="col">{view === 'live' ? 'Published' : 'Changed'}</th></tr></thead>
            <tbody>{rows.map((i) => {
              const k = KINDS[i.kind]
              const sum = answerSummary(i.kind, countsFor(counts, i.id))
              return (
                <tr key={i.id} data-row>
                  <td className="first">
                    <Link className="btitlelink" href={`/coach/${ws}/board/${i.id}`}>{i.pinned ? <span className="bpinmark" title="Pinned"><Icon name="pin" size={14} /><span className="sr">Pinned: </span></span> : null}<strong>{i.title}</strong></Link>
                    <div className="small muted">{i.kind === 'event' ? eventWhen(i) : excerpt(i.body, 90) || ' '}</div>
                  </td>
                  <td data-label="Type"><span className="bkind"><Icon name={k.icon} size={15} />{k.label}</span></td>
                  <td data-label="For">{audienceText(i.audience, chosen.get(i.id) ?? 0)}</td>
                  <td data-label="Answers">{sum || <span className="muted">-</span>}</td>
                  <td data-label={view === 'live' ? 'Published' : 'Changed'}>{day(view === 'live' && i.published_at ? i.published_at : i.updated_at, tz)}</td>
                </tr>
              )
            })}</tbody>
          </table>
        )}
      </section>
    </>
  )
}
