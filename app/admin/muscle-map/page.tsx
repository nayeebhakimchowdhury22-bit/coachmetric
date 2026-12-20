import Link from 'next/link'
import { requireMotionAdmin } from '@/lib/app/motion-data'
import { paged } from '@/lib/app/paged'
import { PageHeader } from '@/components/PageHeader'
import { mappingReport, targetsOf, MUSCLE_DEFS } from '@/lib/app/muscles'

export const dynamic = 'force-dynamic'

// Staff review of the muscle map's mapping over the shared catalogue: how many exercises reach the map, which
// catalogue words are left off it on purpose (broad) and which need a person to decide (ambiguous or unknown).
// Workspace exercises are not read here.
export default async function MuscleMapReport() {
  const supabase = await requireMotionAdmin()
  const rows = await paged<{ id: string; name: string; target: string | null; muscle_group: string }>((a, b) =>
    supabase.from('exercises').select('id, name, target, muscle_group').is('workspace_id', null).is('archived_at', null).order('name').order('id').range(a, b))
  const r = mappingReport(rows)
  const per = new Map<string, number>()
  for (const x of rows) { const p = targetsOf(x).primary; if (p) per.set(p, (per.get(p) ?? 0) + 1) }
  const review = rows.filter((x) => { const t = targetsOf(x); return t.unmapped.some((w) => r.ambiguous.has(w) || r.unknown.has(w)) })
  const list = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])
  return (
    <>
      <PageHeader title="Muscle map coverage" sub={`${r.mapped.toLocaleString('en-GB')} of ${r.total.toLocaleString('en-GB')} shared exercises appear on the map. ${r.noPrimary} have no single main muscle.`}
        back={{ href: '/admin/motion', label: 'Animations' }} />
      <div className="grid2">
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Main muscle</h2>
          <table><tbody>{MUSCLE_DEFS.map((d) => <tr key={d.id}><th scope="row">{d.label}</th><td className="num">{per.get(d.id) ?? 0}</td></tr>)}</tbody></table>
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Needs a decision</h2>
          <p className="small">Words that could mean more than one region. These exercises stay in search but are not placed on the map.</p>
          <table><tbody>{[...list(r.ambiguous), ...list(r.unknown)].map(([w, n]) => <tr key={w}><th scope="row">{w}</th><td className="num">{n}</td></tr>)}</tbody></table>
          <h2>Left off on purpose</h2>
          <p className="small">Whole-body or system words, never drawn as a muscle.</p>
          <table><tbody>{list(r.broad).map(([w, n]) => <tr key={w}><th scope="row">{w}</th><td className="num">{n}</td></tr>)}</tbody></table>
        </section>
      </div>
      {review.length ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Exercises to review ({review.length})</h2>
          <ul className="small">{review.slice(0, 200).map((x) => <li key={x.id}>{x.name} <span className="muted">({x.target ?? x.muscle_group})</span></li>)}</ul>
        </section>
      ) : null}
      <p className="small"><Link href="/admin/motion">Back to animations</Link></p>
    </>
  )
}
