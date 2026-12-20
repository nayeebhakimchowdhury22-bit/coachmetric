import Link from 'next/link'
import { notFound } from 'next/navigation'
import { uuid } from '@/lib/app/context'
import { requireMotionAdmin } from '@/lib/app/motion-data'
import { PageHeader } from '@/components/PageHeader'
import { MotionPlayer } from '@/components/MotionPlayer'
import { ReviewForm } from './ReviewForm'

export const dynamic = 'force-dynamic'

const STATUS_TEXT: Record<string, string> = { pending_review: 'Waiting for review', approved: 'Approved', rejected: 'Rejected' }
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

// One animation version: the exercise it claims to show, the animation itself, its history and the decision.
export default async function MotionReview({ params }: { params: Promise<{ asset: string }> }) {
  const { asset } = await params
  if (!uuid.safeParse(asset).success) notFound()
  const supabase = await requireMotionAdmin()
  const { data: a } = await supabase.from('motion_assets')
    .select('id, catalogue_id, version, renderer_version, profile, gear, muscle, cue, status, review_note, reviewed_at, created_at').eq('id', asset).maybeSingle()
  if (!a) notFound()
  const [{ data: ex }, { data: versions }, { data: log }, { data: next }] = await Promise.all([
    supabase.from('exercises').select('name, category, level, target, equipment_detail, catalogue_flag').eq('catalogue_id', a.catalogue_id).maybeSingle(),
    supabase.from('motion_assets').select('id, version, status, created_at').eq('catalogue_id', a.catalogue_id).order('version', { ascending: false }),
    supabase.from('motion_reviews').select('id, decision, note, reviewed_at, asset_id').in('asset_id', [a.id]).order('id', { ascending: false }).limit(10),
    supabase.from('motion_assets').select('id').eq('status', 'pending_review').neq('id', a.id).order('catalogue_id').limit(1).maybeSingle(),
  ])
  const newest = versions?.[0]?.id === a.id
  const name = ex?.name ?? a.catalogue_id
  return (
    <>
      <PageHeader back={{ href: '/admin/motion', label: 'Exercise animations' }} title={name}
        badge={<span className="row tight"><span className={`pill${a.status === 'approved' ? '' : a.status === 'rejected' ? ' warn' : ' grey'}`}>{STATUS_TEXT[a.status]}</span><span className="pill grey">v{a.version}</span></span>} />
      <div className="mp-review">
        <div>
          <MotionPlayer ws="review" asset={a.id} name={name} />
          <p className="small muted">Drawn with renderer version {a.renderer_version}, profile <code>{a.profile}</code>, gear <code>{a.gear}</code>.</p>
        </div>
        <div>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>What it should show</h2>
            <table><tbody>
              <tr><th scope="row">Exercise ID</th><td><code>{a.catalogue_id}</code></td></tr>
              <tr><th scope="row">Equipment</th><td>{ex?.equipment_detail ?? '—'}</td></tr>
              <tr><th scope="row">Target</th><td>{ex?.target ?? '—'}</td></tr>
              <tr><th scope="row">Category</th><td>{ex?.category ?? '—'}{ex?.level ? ` · ${ex.level}` : ''}</td></tr>
              <tr><th scope="row">On-screen cue</th><td>{a.cue}</td></tr>
              {ex?.catalogue_flag && ex.catalogue_flag !== 'Standard review' ? <tr><th scope="row">Catalogue flag</th><td><span className="pill warn">{ex.catalogue_flag}</span></td></tr> : null}
            </tbody></table>
            <p className="small muted">These are simplified illustrations. Check the exact variation, equipment, grip and path. Similar names are different movements: never approve one because another looked right.</p>
          </section>
          {newest ? (
            <ReviewForm asset={a.id} status={a.status} next={next?.id ?? null} />
          ) : (
            <p className="card notice">A newer version exists, so this one can&apos;t be released. <Link href={`/admin/motion/${versions![0]!.id}`}>Open the newest version</Link>.</p>
          )}
          {a.review_note ? <p className="card"><strong>Last note:</strong> {a.review_note}</p> : null}
          <section className="card">
            <h2 style={{ marginTop: 0 }}>History</h2>
            <ul className="small">
              {(versions ?? []).map((v) => (
                <li key={v.id}>{v.id === a.id ? <strong>v{v.version}</strong> : <Link href={`/admin/motion/${v.id}`}>v{v.version}</Link>} · {STATUS_TEXT[v.status]} · imported {when(v.created_at)}</li>
              ))}
              {(log ?? []).map((l) => <li key={`r${l.id}`}>{when(l.reviewed_at)}: {l.decision}{l.note ? ` (${l.note})` : ''}</li>)}
            </ul>
          </section>
        </div>
      </div>
    </>
  )
}
