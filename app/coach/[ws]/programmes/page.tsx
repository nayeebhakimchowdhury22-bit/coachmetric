import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { DuplicateButton } from './DuplicateButton'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { Photo } from '@/components/Photo'
import { programmePhoto } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export default async function Programmes({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, today } = await loadCoach(ws)
  const [{ data, error }, assigned] = await Promise.all([
    supabase.from('programmes')
      .select('id, name, programme_versions(version, published_at, programme_sessions(name, position))').eq('workspace_id', ws).is('archived_at', null).order('name').limit(100),
    // Active clients on each programme now or from a later start date.
    supabase.from('programme_assignments').select('client_id, programme_versions!inner(programme_id), client_profiles!inner(archived_at)')
      .eq('workspace_id', ws).is('client_profiles.archived_at', null).or(`ends_on.is.null,ends_on.gte.${today}`).limit(5000),
  ])
  if (error) throw new Error('load_failed')
  const clients = new Map<string, Set<string>>()
  for (const a of (assigned.data ?? []) as unknown as { client_id: string; programme_versions: { programme_id: string } }[]) {
    const k = a.programme_versions.programme_id
    if (!clients.has(k)) clients.set(k, new Set())
    clients.get(k)!.add(a.client_id)
  }
  const live = (data ?? []).filter((p) => p.programme_versions.some((v) => v.published_at)).length
  return (
    <>
      <PageHeader title="Programmes" sub={data?.length ? `${data.length} ${data.length === 1 ? 'programme' : 'programmes'} · ${live} live` : undefined}
        actions={<>
          <Link className="btn secondary" href={`/coach/${ws}/programmes/new?starter=upper-lower`}>Upper/lower starter</Link>
          <Link className="btn" href={`/coach/${ws}/programmes/new`}>New programme</Link>
        </>} />
      {!data?.length ? (
        <div className="card"><EmptyState photo="strength" title="No programmes yet" action={<Link className="btn" href={`/coach/${ws}/programmes/new`}>New programme</Link>}>
          <p>Start blank or from the upper/lower starter, publish it, then assign it to a client.</p>
        </EmptyState></div>
      ) : (
        <ul className="list proglist">
          {data.map((p) => {
            const pub = p.programme_versions.filter((v) => v.published_at).map((v) => v.version)
            const draft = p.programme_versions.some((v) => !v.published_at)
            // Session labels from the live version, or from the draft if nothing is live yet.
            const shown = [...p.programme_versions].filter((v) => !pub.length || v.published_at).sort((a, b) => b.version - a.version)[0]
            const labels = [...(shown?.programme_sessions ?? [])].sort((a, b) => a.position - b.position).map((s) => s.name)
            const n = clients.get(p.id)?.size ?? 0
            return (
              <li key={p.id} className="withcover">
                <span className="progcover" aria-hidden="true"><Photo k={programmePhoto(p.name, p.id)} sizes="56px" /></span>
                <div className="progname">
                  <Link href={`/coach/${ws}/programmes/${p.id}`}><strong>{p.name}</strong></Link>
                  <div className="small muted">{labels.length} {labels.length === 1 ? 'session' : 'sessions'}{labels.length ? `: ${labels.join(', ')}` : ''}</div>
                </div>
                <span className="progclients small" title="Active clients on this programme now or from a later start date">{n ? `${n} ${n === 1 ? 'client' : 'clients'}` : <span className="muted">No clients</span>}</span>
                <span className="progstate">
                  {pub.length ? <span className="sbadge reviewed">v{Math.max(...pub)} live</span> : null}
                  {draft ? <span className="sbadge draft">Draft</span> : null}
                </span>
                <DuplicateButton ws={ws} programmeId={p.id} name={p.name} />
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
