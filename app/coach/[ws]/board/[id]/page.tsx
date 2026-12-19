import { notFound } from 'next/navigation'
import { z } from 'zod'
import { loadCoach } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { BoardView } from '@/components/board/BoardView'
import { KINDS, pollShares, toLocalInput, type BoardItem } from '@/lib/app/board'
import { ITEM_COLS } from '@/lib/app/board-data'
import { zoneList } from '@/lib/app/zones'
import { BoardEditor, StatusButtons } from '../BoardEditor'

export const dynamic = 'force-dynamic'

const STATUS = { draft: ['draft', 'Draft'], published: ['reviewed', 'Live'], archived: ['muted', 'Archived'] } as const
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null)
type Named = { client_id: string; client_profiles: { display_name: string; archived_at: string | null } | { display_name: string; archived_at: string | null }[] | null }

// One item for the coach: edit it, see who it went to and, for events and polls, who answered what.
// Names are shown here only; clients see totals.
export default async function BoardItemPage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const { supabase, workspace } = await loadCoach(ws)
  const { data } = await supabase.from('board_items').select(ITEM_COLS).eq('workspace_id', ws).eq('id', id).maybeSingle()
  if (!data) notFound()
  const item = data as unknown as BoardItem
  const tz = item.time_zone ?? workspace.time_zone
  const [options, recips, votes, rsvps, clients] = await Promise.all([
    supabase.from('board_poll_options').select('id, label, position').eq('item_id', id).order('position'),
    supabase.from('board_recipients').select('client_id, client_profiles(display_name, archived_at)').eq('item_id', id).limit(1000),
    item.kind === 'poll' ? supabase.from('board_votes').select('client_id, option_id, client_profiles(display_name, archived_at)').eq('item_id', id).limit(2000) : Promise.resolve({ data: [] }),
    item.kind === 'event' ? supabase.from('board_rsvps').select('client_id, response, client_profiles(display_name, archived_at)').eq('item_id', id).limit(2000) : Promise.resolve({ data: [] }),
    supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).is('archived_at', null).order('display_name').limit(1000),
  ])
  const name = (r: Named) => one(r.client_profiles)?.display_name ?? 'Former client'
  const opts = (options.data ?? []) as { id: string; label: string }[]
  const sentTo = ((recips.data ?? []) as unknown as Named[]).map((r) => ({ id: r.client_id, name: name(r), archived: !!one(r.client_profiles)?.archived_at }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const active = (clients.data ?? []).map((c) => ({ id: c.id as string, name: c.display_name as string }))
  const audience = item.audience === 'everyone' ? active : sentTo.filter((s) => !s.archived)
  const [cls, label] = STATUS[item.status]

  const voteRows = (votes.data ?? []) as unknown as (Named & { option_id: string })[]
  const rsvpRows = (rsvps.data ?? []) as unknown as (Named & { response: string })[]
  const answered = new Set([...voteRows, ...rsvpRows].map((r) => r.client_id))
  const waiting = audience.filter((a) => !answered.has(a.id))
  const names = (rows: Named[]) => rows.map(name).sort((a, b) => a.localeCompare(b))

  const answersPanel = (
    <>
        {item.kind === 'event' || item.kind === 'poll' ? (
          <section className="card panel banswers" aria-labelledby="answers-h">
            <div className="panelbar"><h2 id="answers-h">Answers</h2><span className="small muted">Only you see names. Clients see totals.</span></div>
            {item.kind === 'event' ? (
              <div className="banscols">
                {([['going', 'Going'], ['not_going', "Can't make it"]] as const).map(([k, t]) => {
                  const list = names(rsvpRows.filter((r) => r.response === k))
                  return <div key={k}><h3>{t} <span className="tcount">{list.length}</span></h3>{list.length ? <ul className="bnames">{list.map((n, i) => <li key={i}>{n}</li>)}</ul> : <p className="small muted">No one yet.</p>}</div>
                })}
                <div><h3>No answer yet <span className="tcount">{waiting.length}</span></h3>{waiting.length ? <ul className="bnames muted">{waiting.map((w) => <li key={w.id}>{w.name}</li>)}</ul> : <p className="small muted">Everyone has answered.</p>}</div>
              </div>
            ) : (
              <div className="banspoll">
                {(() => {
                  const counts = new Map<string, number>()
                  for (const v of voteRows) counts.set(v.option_id, (counts.get(v.option_id) ?? 0) + 1)
                  const shares = pollShares(opts, counts)
                  return (
                    <ul className="bresults">
                      {opts.map((o) => {
                        const s = shares.find((x) => x.id === o.id)!
                        const who = names(voteRows.filter((v) => v.option_id === o.id))
                        return (
                          <li key={o.id}>
                            <span className="brlabel">{o.label}</span>
                            <span className="brpct">{s.n} · {s.pct}%</span>
                            <span className="brbar" aria-hidden="true"><span style={{ width: `${s.pct}%` }} /></span>
                            {who.length ? <span className="small muted brwho">{who.join(', ')}</span> : null}
                          </li>
                        )
                      })}
                    </ul>
                  )
                })()}
                <p className="small muted">{voteRows.length} {voteRows.length === 1 ? 'vote' : 'votes'} · {waiting.length} not voted yet{waiting.length && waiting.length <= 12 ? `: ${waiting.map((w) => w.name).join(', ')}` : ''}</p>
              </div>
            )}
          </section>
        ) : null}
    </>
  )

  return (
    <>
      <PageHeader title={item.title} back={{ href: `/coach/${ws}/board`, label: 'Noticeboard' }} badge={<span className={`sbadge ${cls}`}>{label}</span>}
        sub={`${KINDS[item.kind].label} · ${item.audience === 'everyone' ? 'Everyone, including clients who join later' : `${sentTo.length} chosen ${sentTo.length === 1 ? 'client' : 'clients'}`}`}
        actions={<StatusButtons ws={ws} id={id} status={item.status} everPublished={!!item.published_at} />} />

      {item.status !== 'draft' ? answersPanel : null /* drafts have no answers */}

      {item.status === 'archived' ? (
        <div className="boardedit">
          <section className="card">
            <p className="notice">Archived: clients don&apos;t see this, even from an old link. Answers are kept. Restore it as a draft to edit or publish it again.</p>
            <BoardView item={item} tz={tz} heading="h2" />
          </section>
        </div>
      ) : (
        <BoardEditor ws={ws} zones={zoneList(tz)} clients={active} initial={{
          id, status: item.status, locked: voteRows.length > 0, kind: item.kind, title: item.title, body: item.body, link: item.link_url ?? '',
          starts: toLocalInput(item.starts_at, tz), ends: toLocalInput(item.ends_at, tz), tz, place: item.place ?? '',
          audience: item.audience, recipients: sentTo.filter((s) => !s.archived).map((s) => s.id), options: opts.map((o) => o.label), pinned: item.pinned,
        }} />
      )}


      {item.audience === 'selected' && sentTo.some((s) => s.archived) ? (
        <p className="small muted">Archived clients on the list no longer see this: {sentTo.filter((s) => s.archived).map((s) => s.name).join(', ')}.</p>
      ) : null}
    </>
  )
}
