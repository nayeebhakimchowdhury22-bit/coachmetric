import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { cap, splitTargets, toLines } from '@/lib/app/exercises'
import { ExerciseForm, ExerciseStatus } from '../ExerciseForm'
import { PageHeader } from '@/components/PageHeader'
import { MotionPlayer } from '@/components/MotionPlayer'
import { DemoVideo } from '@/components/DemoVideo'
import { catalogueVideo } from '@/lib/app/demo-video'
import { howTo } from '@/lib/app/howto'
import { Drawer } from '@/components/clients/Drawer'
import { motionIndex } from '@/lib/app/motion-data'
import { MotionHide } from '../MotionHide'

export const dynamic = 'force-dynamic'

// Exercise reference page. Wide screens: demonstration, cues and instructions on the left (about 65%),
// the facts as label-and-value rows on the right. Editing (or making your own copy of a built-in) opens
// in a side panel at ?edit=1 so the reference stays readable.
export default async function ExerciseDetail({ params, searchParams }: { params: Promise<{ ws: string; id: string }>; searchParams: Promise<{ saved?: string; edit?: string }> }) {
  const { ws, id } = await params
  const { saved, edit } = await searchParams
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
  const targets = splitTargets(x.target)
  const video = catalogueVideo(x.catalogue_id)
  // Catalogue exercises ship without words; show the written steps for their kind of movement until the coach
  // writes their own version.
  const general = !x.cues && !x.instructions && builtIn ? howTo(x) : null
  const cues = general ? general.cues : toLines(x.cues)
  const steps = general ? general.steps : toLines(x.instructions)
  const self = `/coach/${ws}/exercises/${x.id}`
  const editing = edit === '1'
  const editLabel = builtIn ? 'Make your own version' : 'Edit exercise'
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/exercises`, label: 'Exercises' }} title={x.name}
        badge={<span className="row tight">{builtIn ? <span className="pill grey">Built-in</span> : null}{x.archived_at ? <span className="pill grey">Archived</span> : null}{x.review_status === 'needs_review' ? <span className="pill warn">Needs review</span> : null}</span>}
        actions={<Link className={builtIn ? 'btn secondary' : 'btn'} href={`${self}?edit=1`} scroll={false} id="ex-edit">{editLabel}</Link>} />
      {saved ? <p className="card notice" role="status">Saved as your own exercise. The built-in version is unchanged.</p> : null}
      <div className="exref">
        <div className="exmainc">
          {demo || video ? (
            <section className="exsec" aria-labelledby="demo-h">
              <h2 id="demo-h">Demonstration</h2>
              {demo ? <>
                <MotionPlayer ws={ws} asset={demo.asset} name={x.name} />
                <p className="small muted">{demo.hidden ? 'Hidden from your clients.' : 'Clients see this beside the exercise in their workout.'}</p>
                <MotionHide ws={ws} catalogueId={demo.catalogue_id} hidden={demo.hidden} />
              </> : null}
              {video ? <DemoVideo video={video.id} channel={video.channel} name={x.name} compact={!!demo} /> : null}
            </section>
          ) : null}
          <section className="exsec notebox" aria-labelledby="cues-h">
            <h2 id="cues-h">Coaching cues</h2>
            {general ? <p className="small muted howto-note">General cues for a {general.family}, shown to clients until you make your own version.</p> : null}
            {cues.length ? <ul className="cuelist">{cues.map((c, n) => <li key={n}>{c}</li>)}</ul>
              : <p className="empty-note">No coaching cues added.</p>}
          </section>
          <section className="exsec notebox" aria-labelledby="ins-h">
            <h2 id="ins-h">Instructions</h2>
            {steps.length > 1 ? <ol className="steplist">{steps.map((c, n) => <li key={n}>{c}</li>)}</ol>
              : steps.length ? <p className="exprose">{steps[0]}</p>
              : <p className="empty-note">No instructions added.</p>}
          </section>
        </div>
        <aside className="exside" aria-label="Details">
          <dl className="kv">
            <div><dt>Muscle group</dt><dd>{cap(x.muscle_group)}</dd></div>
            {targets.length ? <div><dt>Targets</dt><dd>{targets.join(', ')}</dd></div> : null}
            <div><dt>Equipment</dt><dd>{x.equipment_detail ?? cap(x.equipment)}</dd></div>
            {x.level && x.level !== 'Unrated' ? <div><dt>Difficulty</dt><dd>{x.level}</dd></div> : null}
            {x.category ? <div><dt>Category</dt><dd>{x.category}</dd></div> : null}
            <div><dt>Used in</dt><dd>{uses.count ?? 0} {uses.count === 1 ? 'session' : 'sessions'}</dd></div>
            <div><dt>Source</dt><dd>{builtIn ? 'CoachMetric library' : base.data ? `Your copy of ${base.data.name}` : 'Created by you'}</dd></div>
            {x.aliases?.length ? <div><dt>Other names</dt><dd>{x.aliases.join(', ')}</dd></div> : null}
            {x.video_url ? <div><dt>Video</dt><dd><a href={x.video_url} target="_blank" rel="noopener noreferrer">Open link</a></dd></div> : null}
          </dl>
          {!builtIn ? <ExerciseStatus ws={ws} id={x.id} archived={!!x.archived_at} needsReview={x.review_status === 'needs_review'} /> : null}
        </aside>
      </div>
      {editing ? (
        <Drawer title={editLabel} closeHref={self} returnTo="ex-edit" wide closeLabel="Close editor">
          {builtIn ? <p className="small muted" style={{ margin: 0 }}>Built-in exercises can&apos;t be changed. Saving creates your own copy; programmes that use the built-in keep it.</p> : null}
          <ExerciseForm ws={ws} initial={{ id: x.id, builtIn, name: x.name, aliases: x.aliases ?? [], muscle: x.muscle_group, equipment: x.equipment,
            cues: x.cues ?? (general ? general.cues.join('\n') : ''), instructions: x.instructions ?? (general ? general.steps.join('\n') : ''), video: x.video_url ?? '' }} />
        </Drawer>
      ) : null}
    </>
  )
}
