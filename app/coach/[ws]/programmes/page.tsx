import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'

export const dynamic = 'force-dynamic'

export default async function Programmes({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const { data, error } = await supabase.from('programmes')
    .select('id, name, programme_versions(version, published_at)').eq('workspace_id', ws).is('archived_at', null).order('name').limit(100)
  if (error) throw new Error('load_failed')
  return (
    <>
      <div className="spread"><h1>Programmes</h1><Link className="btn small" href={`/coach/${ws}/programmes/new`}>New programme</Link></div>
      {!data?.length ? <p className="empty card">No programmes yet. Create one, publish it, then assign it to a client.</p> : (
        <ul className="list">
          {data.map((p) => {
            const pub = p.programme_versions.filter((v) => v.published_at).map((v) => v.version)
            const draft = p.programme_versions.some((v) => !v.published_at)
            return (
              <li key={p.id}>
                <Link href={`/coach/${ws}/programmes/${p.id}`}><strong>{p.name}</strong></Link>
                <span>
                  {pub.length ? <span className="pill">v{Math.max(...pub)} live</span> : null}{' '}
                  {draft ? <span className="pill grey">Draft</span> : null}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
