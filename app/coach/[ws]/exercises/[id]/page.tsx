import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { cap } from '@/lib/app/exercises'
import { ExerciseForm, ExerciseStatus } from '../ExerciseForm'
import { PageHeader } from '@/components/PageHeader'
import { MotionPlayer } from '@/components/MotionPlayer'
import { motionIndex } from '@/lib/app/motion-data'
import { MotionHide } from '../MotionHide'

export const dynamic = 'force-dynamic'

export default async function ExerciseDetail({ params, searchParams }: { params: Promise<{ ws: string; id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { ws, id } = await params
  const { saved } = await searchParams
  if (!uuid.safeParse(id).success) notFound()
  const { supabase } = await loadCoach(ws)
  const { data: x } = await supabase.from('exercises')
    .select('id, workspace_id, name, aliases, muscle_group, equipment, cues, instructions, video_url, source, review_status, archived_at, based_on, created_at, catalogue_id, category, level, target, equipment_detail')
    .eq('id', id).maybeSingle()
  if (!x || (x.workspace_id && x.workspace_id !== ws)) notFound()
  const [base, uses, motion] = await Promise.all([
    x.based_on ? supabase.from('exercises').select('name').eq('id', x.based_on).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('session_exercises').select('session_id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('exercise_id', id),
    motionIndex(supabase, ws),
  ])
  const demo = motion.get(x.id)
  const builtIn = x.source === 'built_in'
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/exercises`, label: 'Exercises' }} title={x.name}
        badge={<span className="row tight">{builtIn ? <span className="pill grey">Built-in</span> : <span className="pill">Yours</span>}{x.archived_at ? <span className="pill grey">Archived</span> : null}{x.review_status === 'needs_review' ? <span className="pill warn">Needs review</span> : null}</span>} />
      {saved ? <p className="card notice" role="status">Saved as your own exercise. The built-in one is unchanged for everyone else.</p> : null}
      <section className="card">
        <table><tbody>
          <tr><th scope="row">Muscle group</th><td>{cap(x.muscle_group)}</td></tr>
          <tr><th scope="row">Equipment</th><td>{x.equipment_detail ?? cap(x.equipment)}</td></tr>
          {x.target ? <tr><th scope="row">Target</th><td>{x.target}</td></tr> : null}
          {x.category ? <tr><th scope="row">Category</th><td>{x.category}{x.level && x.level !== 'Unrated' ? ` · ${x.level}` : ''}</td></tr> : null}
          {x.aliases?.length ? <tr><th scope="row">Other names</th><td>{x.aliases.join(', ')}</td></tr> : null}
          <tr><th scope="row">Source</th><td>{builtIn ? (x.catalogue_id ? <>CoachMetric catalogue <span className="small muted">({x.catalogue_id})</span></> : 'CoachMetric built-in') : base.data ? `Your copy of ${base.data.name}` : 'Created by you'}</td></tr>
          <tr><th scope="row">Used in programmes</th><td>{uses.count ?? 0} {uses.count === 1 ? 'session' : 'sessions'}</td></tr>
          {x.video_url ? <tr><th scope="row">Demonstration</th><td><a href={x.video_url} target="_blank" rel="noopener noreferrer">Open link</a></td></tr> : null}
        </tbody></table>
        {x.cues ? <><h2>Coaching cues</h2><p style={{ whiteSpace: 'pre-line' }}>{x.cues}</p></> : null}
        {x.instructions ? <><h2>Instructions</h2><p style={{ whiteSpace: 'pre-line' }}>{x.instructions}</p></> : null}
        {!builtIn ? <ExerciseStatus ws={ws} id={x.id} archived={!!x.archived_at} needsReview={x.review_status === 'needs_review'} /> : null}
      </section>
      {demo ? (
        <section className="card" aria-labelledby="demo-h">
          <h2 id="demo-h" style={{ marginTop: 0 }}>Demonstration</h2>
          <p className="small muted">{demo.hidden ? 'Hidden from your clients. Only you can see it.' : 'Your clients see this next to the exercise in their workout.'}</p>
          <MotionPlayer ws={ws} asset={demo.asset} name={x.name} />
          <MotionHide ws={ws} catalogueId={demo.catalogue_id} hidden={demo.hidden} />
        </section>
      ) : null}
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{builtIn ? 'Make your own version' : 'Edit'}</h2>
        {builtIn ? <p className="small muted">Built-in exercises can't be changed. Saving here creates your own copy; programmes that already use the built-in keep it.</p> : null}
        <ExerciseForm ws={ws} initial={{ id: x.id, builtIn, name: x.name, aliases: x.aliases ?? [], muscle: x.muscle_group, equipment: x.equipment,
          cues: x.cues ?? '', instructions: x.instructions ?? '', video: x.video_url ?? '' }} />
      </section>
    </>
  )
}
