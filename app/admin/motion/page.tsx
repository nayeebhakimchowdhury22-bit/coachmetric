import Link from 'next/link'
import { requireMotionAdmin } from '@/lib/app/motion-data'
import { PageHeader } from '@/components/PageHeader'
import { paged } from '@/lib/app/paged'

export const dynamic = 'force-dynamic'

const STATUS = [
  { k: 'pending_review', label: 'Waiting for review' }, { k: 'approved', label: 'Approved' }, { k: 'rejected', label: 'Rejected' },
] as const
type Status = (typeof STATUS)[number]['k']
type Row = { id: string; catalogue_id: string; version: number; status: Status; profile: string; reviewed_at: string | null; created_at: string }
type Ex = { catalogue_id: string; name: string; equipment_detail: string | null; category: string | null; catalogue_flag: string | null }
type Imp = { id: number; kind: string; summary: Record<string, unknown>; created_at: string }

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

// The review queue: every animation version, newest version first per exercise, filtered by status and search.
export default async function MotionQueue({ searchParams }: { searchParams: Promise<{ s?: string; q?: string }> }) {
  const sp = await searchParams
  const status: Status = STATUS.some((x) => x.k === sp.s) ? (sp.s as Status) : 'pending_review'
  const q = (sp.q ?? '').trim().slice(0, 60)
  const supabase = await requireMotionAdmin()
  const [all, imports] = await Promise.all([
    paged<Row>((a, b) => supabase.from('motion_assets').select('id, catalogue_id, version, status, profile, reviewed_at, created_at')
      .order('catalogue_id').order('version', { ascending: false }).range(a, b)),
    supabase.from('motion_imports').select('id, kind, summary, created_at').order('id', { ascending: false }).limit(5),
  ])
  // Only the newest version of each exercise is in the queue; older ones are history on the detail page.
  const newest = all.filter((r, i) => i === 0 || all[i - 1]!.catalogue_id !== r.catalogue_id)
  const ids = [...new Set(newest.map((r) => r.catalogue_id))]
  const names = new Map<string, Ex>()
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await supabase.from('exercises').select('catalogue_id, name, equipment_detail, category, catalogue_flag').in('catalogue_id', ids.slice(i, i + 300))
    for (const e of (data ?? []) as Ex[]) names.set(e.catalogue_id, e)
  }
  const count = (s: Status) => newest.filter((r) => r.status === s).length
  const rows = newest.filter((r) => r.status === status)
    .map((r) => ({ ...r, ex: names.get(r.catalogue_id) }))
    .filter((r) => !q || (r.ex?.name ?? '').toLowerCase().includes(q.toLowerCase()) || r.catalogue_id === q)
    .sort((a, b) => (a.ex?.name ?? '').localeCompare(b.ex?.name ?? '', 'en-GB'))
  const href = (s: Status) => `/admin/motion?s=${s}${q ? `&q=${encodeURIComponent(q)}` : ''}`

  return (
    <>
      <PageHeader title="Exercise animations" sub="Check each animation against its exact exercise before clients can see it."
        actions={<><Link className="btn secondary" href="/admin/muscle-map">Muscle map coverage</Link><Link className="btn secondary" href="/admin/motion/import">Import files</Link></>} />
      <nav className="row tight" aria-label="Status">
        {STATUS.map((s) => (
          <Link key={s.k} href={href(s.k)} className={`btn small ${s.k === status ? '' : 'secondary'}`} aria-current={s.k === status ? 'page' : undefined}>
            {s.label} ({count(s.k)})
          </Link>
        ))}
      </nav>
      <form className="row tight" role="search" action="/admin/motion" style={{ margin: '12px 0' }}>
        <input type="hidden" name="s" value={status} />
        <label className="sr" htmlFor="mq">Search animations</label>
        <input id="mq" name="q" type="search" defaultValue={q} placeholder="Exercise name or cm_ id" />
        <button className="btn small secondary" type="submit">Search</button>
      </form>
      {!all.length ? <p className="card">No animations yet. Use <Link href="/admin/motion/import">Import files</Link> to add the catalogue, renderer and manifest.</p> : null}
      {all.length && !rows.length ? <p className="empty">Nothing here.</p> : null}
      {rows.length ? (
        <section className="card">
          <table>
            <thead><tr><th scope="col">Exercise</th><th scope="col">Equipment</th><th scope="col">Version</th><th scope="col">Check</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row"><Link href={`/admin/motion/${r.id}`}>{r.ex?.name ?? r.catalogue_id}</Link><br /><span className="small muted">{r.catalogue_id}</span></th>
                  <td>{r.ex?.equipment_detail ?? ''}</td>
                  <td>v{r.version}</td>
                  <td>{r.ex?.catalogue_flag && r.ex.catalogue_flag !== 'Standard review' ? <span className="pill warn">{r.ex.catalogue_flag}</span> : <span className="small muted">Standard</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {imports.data?.length ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Recent imports</h2>
          <ul>
            {(imports.data as Imp[]).map((i) => {
              const s = i.summary as { added?: number; updated?: number; unmatched?: string[]; invalid?: string[]; unrendered?: number; version?: number }
              return (
                <li key={i.id} className="small">
                  {when(i.created_at)} · {i.kind}: {i.kind === 'renderer' ? `renderer version ${s.version}` : `${s.added ?? 0} added${s.updated ? `, ${s.updated} updated` : ''}${s.unrendered ? `, ${s.unrendered} without a clip` : ''}`}
                  {s.unmatched?.length ? <> · <strong>{s.unmatched.length} unmatched</strong> ({s.unmatched.slice(0, 20).join(', ')}{s.unmatched.length > 20 ? ', …' : ''})</> : null}
                  {s.invalid?.length ? <> · {s.invalid.length} invalid ({s.invalid.slice(0, 10).join(', ')})</> : null}
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
    </>
  )
}
