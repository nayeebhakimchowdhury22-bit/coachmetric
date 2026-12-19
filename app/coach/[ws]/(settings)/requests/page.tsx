import { loadCoach } from '@/lib/app/context'
import { RequestActions, type Req } from '@/components/PrivacyRequests'
import { KIND, STATUS } from '@/lib/app/privacy-labels'
import { EmptyState } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export default async function Requests({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const { data, error } = await supabase.from('rights_requests')
    .select('id, kind, status, received_at, due_at, outcome, client_id').eq('workspace_id', ws)
    .order('received_at', { ascending: false }).limit(100)
  if (error) throw new Error('load_failed')
  const rows = (data ?? []) as Req[]
  const ids = [...new Set(rows.map((r) => r.client_id).filter(Boolean))] as string[]
  const names = ids.length ? (await supabase.from('client_profiles').select('id, display_name').in('id', ids)).data ?? [] : []
  const nameOf = (id: string | null) => names.find((n) => n.id === id)?.display_name ?? 'Erased client'
  const open = rows.filter((r) => r.status === 'open' || r.status === 'in_progress')
  const closed = rows.filter((r) => !open.includes(r))
  return (
    <>
      <h2 className="sechead">Data requests</h2>
      <p className="muted">Clients send these from their Settings page. Reply within one month. The dates below are worked out for you.</p>
      {!open.length ? <section className="card"><EmptyState icon="shield" title="No open requests">
        <p>When a client asks for a copy of their data, a correction or erasure, it appears here with the date you need to reply by.</p></EmptyState></section> : (
        <ul className="list">
          {open.map((r) => (
            <li key={r.id} style={{ display: 'block' }}>
              <p style={{ margin: 0 }}><strong>{nameOf(r.client_id)}</strong>: {KIND[r.kind]}</p>
              <p className="small muted" style={{ marginTop: 0 }}>{STATUS[r.status]}. Sent {day(r.received_at)}, reply by <strong>{day(r.due_at)}</strong>.</p>
              {r.kind === 'erasure' ? <p className="small">Archive the client, then use “Erase client data” on their page. That completes this request.</p> : null}
              <RequestActions ws={ws} r={r} />
            </li>
          ))}
        </ul>
      )}
      {closed.length ? (
        <>
          <h2>Closed</h2>
          <ul className="list">
            {closed.map((r) => (
              <li key={r.id}><span>{nameOf(r.client_id)}: {KIND[r.kind]}</span><span className="small muted">{STATUS[r.status]}</span></li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  )
}
