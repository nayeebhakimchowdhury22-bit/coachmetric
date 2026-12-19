import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { DuplicateButton } from './DuplicateButton'

export const dynamic = 'force-dynamic'

export default async function Programmes({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const { data, error } = await supabase.from('programmes')
    .select('id, name, programme_versions(version, published_at, programme_sessions(name, position))').eq('workspace_id', ws).is('archived_at', null).order('name').limit(100)
  if (error) throw new Error('load_failed')
  return (
    <>
      <div className="spread"><h1>Programmes</h1>
        <span className="row tight">
          <Link className="btn small secondary" href={`/coach/${ws}/programmes/new?starter=upper-lower`}>Upper/lower starter</Link>
          <Link className="btn small" href={`/coach/${ws}/programmes/new`}>New programme</Link>
        </span>
      </div>
      <p className="small muted">Programmes are templates: publish one, then assign it to clients with a start date. Duplicate one to make a variation without changing the original.</p>
      {!data?.length ? <p className="empty card">No programmes yet. Start blank or from the upper/lower starter, publish it, then assign it to a client.</p> : (
        <ul className="list proglist">
          {data.map((p) => {
            const pub = p.programme_versions.filter((v) => v.published_at).map((v) => v.version)
            const draft = p.programme_versions.some((v) => !v.published_at)
            // Session labels from the live version, or from the draft if nothing is live yet.
            const shown = [...p.programme_versions].filter((v) => !pub.length || v.published_at).sort((a, b) => b.version - a.version)[0]
            const labels = [...(shown?.programme_sessions ?? [])].sort((a, b) => a.position - b.position).map((s) => s.name)
            return (
              <li key={p.id}>
                <div>
                  <Link href={`/coach/${ws}/programmes/${p.id}`}><strong>{p.name}</strong></Link>
                  <div className="small muted">{labels.length} {labels.length === 1 ? 'session' : 'sessions'}{labels.length ? `: ${labels.join(', ')}` : ''}</div>
                </div>
                <span className="row tight">
                  {pub.length ? <span className="pill">v{Math.max(...pub)} live</span> : null}
                  {draft ? <span className="pill grey">Draft</span> : null}
                  <DuplicateButton ws={ws} programmeId={p.id} name={p.name} compact />
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
