import { doneText } from '@/lib/app/plan'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadMyClient, uuid } from '@/lib/app/context'
import { libraryItems, LIB_COLS } from '@/lib/app/library-data'
import { motionIndex } from '@/lib/app/motion-data'
import { muscleDef, muscleLabel, parseQuery, queryString, selectionTitle, targetsOf, type MuscleId } from '@/lib/app/muscles'
import { toLines } from '@/lib/app/exercises'
import { PageHeader } from '@/components/PageHeader'
import { MotionPlayer } from '@/components/MotionPlayer'
import { DemoVideo } from '@/components/DemoVideo'
import { catalogueVideo } from '@/lib/app/demo-video'
import { howTo } from '@/lib/app/howto'
import { Figure, MiniFigure } from '@/components/anatomy/Figure'
import { Icon } from '@/components/Icon'
import { BackToWorkout } from './BackToWorkout'
import '@/app/library.css'
import '@/app/exercise.css'

export const dynamic = 'force-dynamic'

const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const EQUIP: Record<string, string> = { dumbbell: 'Dumbbells', barbell: 'Barbell', kettlebell: 'Kettlebells', cable: 'Cable', machine: 'Machine', bodyweight: 'Bodyweight', other: 'Other' }

// One exercise from the library, for a client. Read-only: browsing never changes the coach's programme.
export default async function LibraryExercise({ params, searchParams }: { params: Promise<{ ws: string; id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ws, id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const sp = await searchParams
  const { supabase, client } = await loadMyClient(ws)
  const { data: x } = await supabase.from('exercises').select(`${LIB_COLS}, cues, instructions, archived_at`).eq('id', id).maybeSingle()
  // Only the shared catalogue and this coach's own exercises; anything else is simply not found.
  if (!x || (x.workspace_id && x.workspace_id !== ws)) notFound()

  const back = queryString(parseQuery(sp))
  const fromSel = parseQuery(sp).muscles
  const [motion, { items }, { data: logs }, { data: inPlan }] = await Promise.all([
    motionIndex(supabase, ws),
    libraryItems(supabase, ws),
    // The client's own sets for this exercise (row-level security limits this to them).
    supabase.from('workout_logs').select('id, local_date, set_logs!inner(exercise_id, set_number, kg, reps, seconds, warmup)')
      .eq('client_id', client.id).eq('set_logs.exercise_id', id).order('local_date', { ascending: false }).limit(3),
    supabase.from('session_exercises').select('alternatives').eq('exercise_id', id).limit(20),
  ])
  const demo = motion.get(id)
  const t = targetsOf(x)
  const video = catalogueVideo(x.catalogue_id)
  // The exercise's own words win; catalogue exercises without any get the written steps for their kind of movement.
  const own = { cues: toLines(x.cues), steps: toLines(x.instructions) }
  const general = !x.workspace_id && !own.steps.length && !own.cues.length ? howTo(x) : null
  const cues = general ? general.cues : own.cues
  const steps = general ? general.steps : own.steps

  // Similar exercises: the same main muscle in the same catalogue, the same kind of equipment first.
  const similar = t.primary ? items
    .filter((i) => i.id !== id)
    .map((i) => ({ i, tt: targetsOf(i) }))
    .filter(({ tt }) => tt.primary === t.primary)
    .sort((a, b) => Number(b.i.equipment === x.equipment) - Number(a.i.equipment === x.equipment) || Number(b.i.animated) - Number(a.i.animated) || a.i.name.localeCompare(b.i.name))
    .slice(0, 6) : []
  // Swaps the coach allows for this exercise in the client's own plan.
  const swapIds = [...new Set((inPlan ?? []).flatMap((r) => (r.alternatives ?? []) as string[]))]
  const swaps = items.filter((i) => swapIds.includes(i.id))

  const last = (logs ?? [])[0]
  const lastSets = last ? [...last.set_logs].filter((s) => !s.warmup).sort((a, b) => a.set_number - b.set_number) : []
  const views = (['front', 'back'] as const).filter((v) => [t.primary, ...t.secondary].some((m) => m && muscleDef(m).views.includes(v)))
  const backLabel = fromSel.length ? selectionTitle(fromSel) : 'Muscle map'

  return (
    <>
      <PageHeader crumbs={[{ href: `/c/${ws}/train`, label: 'Train' }, { href: `/c/${ws}/train/library${back}`, label: backLabel }]} title={x.name}
        sub={[x.equipment_detail ?? EQUIP[x.equipment], x.level && x.level !== 'Unrated' ? x.level : null, x.category].filter(Boolean).join(' · ')} />
      <BackToWorkout ws={ws} />
      <div className="lex">
        <div className="lex-main">
          {demo || video ? (
            <section className="exsec" aria-labelledby="demo-h">
              <h2 id="demo-h">Demonstration</h2>
              {demo ? <MotionPlayer ws={ws} asset={demo.asset} name={x.name} /> : null}
              {video ? <DemoVideo video={video.id} channel={video.channel} name={x.name} compact={!!demo} /> : null}
            </section>
          ) : null}
          <section className="lex-anat" aria-labelledby="mus-h">
            <div className="lex-anathead">
              <h2 id="mus-h">Muscles worked</h2>
              <ul className="lex-legend">
                <li><span className="key k1" aria-hidden="true" />Main{t.primary ? `: ${muscleLabel(t.primary)}` : ''}</li>
                {t.secondary.length ? <li><span className="key k2" aria-hidden="true" />Supporting: {t.secondary.map(muscleLabel).join(', ')}</li> : null}
              </ul>
            </div>
            {views.length ? (
              <div className={`lex-figs n${views.length}`}>
                {views.map((v) => (
                  <figure key={v}>
                    <Figure view={v} className="fig-mini lg" title={`${v === 'front' ? 'Front' : 'Back'}: ${[t.primary, ...t.secondary].filter((m): m is MuscleId => !!m && muscleDef(m).views.includes(v)).map(muscleLabel).join(', ')}`}
                      state={(m) => (m === t.primary ? 'primary' : t.secondary.includes(m) ? 'secondary' : undefined)} />
                    <figcaption>{v === 'front' ? 'Front' : 'Back'}</figcaption>
                  </figure>
                ))}
              </div>
            ) : <p className="muted">The catalogue lists this as {t.unmapped.join(', ').toLowerCase() || 'a whole-body movement'}, so no single muscle is shown.</p>}
          </section>
          {steps.length ? (
            <section className="exsec" aria-labelledby="ins-h">
              <h2 id="ins-h">How to do it</h2>
              {general ? <p className="small muted howto-note">General steps for a {general.family}. Follow your coach&apos;s notes where they differ.</p> : null}
              {steps.length > 1 ? <ol className="steplist">{steps.map((c, n) => <li key={n}>{c}</li>)}</ol> : <p className="exprose">{steps[0]}</p>}
            </section>
          ) : null}
          {cues.length ? (
            <section className="exsec" aria-labelledby="cues-h">
              <h2 id="cues-h">Coaching cues</h2>
              <ul className="cuelist">{cues.map((c, n) => <li key={n}>{c}</li>)}</ul>
            </section>
          ) : null}
          {!demo && !video && !steps.length && !cues.length ? (
            <p className="lex-none">No demonstration or written steps for this exercise yet. Ask your coach if you&apos;re unsure how to do it.</p>
          ) : null}
        </div>

        <aside className="lex-side" aria-label="Details">
          <dl className="kv lex-kv">
            <div><dt>Main muscle</dt><dd>{t.primary ? muscleLabel(t.primary) : 'Not one muscle'}</dd></div>
            {t.secondary.length ? <div><dt>Supporting</dt><dd>{t.secondary.map(muscleLabel).join(', ')}</dd></div> : null}
            {t.unmapped.length ? <div><dt>Also listed</dt><dd>{t.unmapped.join(', ')}</dd></div> : null}
            <div><dt>Equipment</dt><dd>{x.equipment_detail ?? EQUIP[x.equipment]}</dd></div>
            {x.level && x.level !== 'Unrated' ? <div><dt>Difficulty</dt><dd>{x.level}</dd></div> : null}
            {x.category ? <div><dt>Type</dt><dd>{x.category}</dd></div> : null}
          </dl>
          <section className="lex-lastbox" aria-labelledby="last-h">
            <h2 id="last-h">Your last time</h2>
            {last && lastSets.length ? (
              <p className="lex-last"><strong>{lastSets.map((s) => doneText(s)).join(', ')}</strong><span>{day(last.local_date)}</span></p>
            ) : <p className="muted">You haven&apos;t logged this exercise yet.</p>}
          </section>
          {t.primary ? (
            <Link className="btn secondary lex-more" href={`/c/${ws}/train/library?m=${t.primary}${muscleDef(t.primary).views.includes('front') ? '' : '&v=back'}`}>
              All {muscleLabel(t.primary).toLowerCase()} exercises
            </Link>
          ) : null}
        </aside>
      </div>

      {swaps.length ? (
        <section aria-labelledby="swap-h" className="lex-alts">
          <h2 id="swap-h">Swaps your coach allows</h2>
          <p className="small muted">Change to one of these from the exercise in your workout.</p>
          <AltList ws={ws} rows={swaps} qs={back} />
        </section>
      ) : null}
      {similar.length ? (
        <section aria-labelledby="sim-h" className="lex-alts">
          <h2 id="sim-h">Similar exercises</h2>
          <p className="small muted">Same main muscle. Your programme doesn&apos;t change unless your coach changes it.</p>
          <AltList ws={ws} rows={similar.map((s) => s.i)} qs={back} />
        </section>
      ) : null}
    </>
  )
}

function AltList({ ws, rows, qs }: { ws: string; rows: Awaited<ReturnType<typeof libraryItems>>['items']; qs: string }) {
  return (
    <ol className="mlib-list" role="list">
      {rows.map((i) => {
        const tt = targetsOf(i)
        const m = tt.primary ?? tt.secondary[0]
        return (
          <li key={i.id}>
            <Link href={`/c/${ws}/train/library/${i.id}${qs}`} className="mlib-row">
              <span className="mlib-thumb"><MiniFigure primary={tt.primary} secondary={tt.secondary} view={m && !muscleDef(m).views.includes('front') ? 'back' : 'front'} /></span>
              <span className="mlib-main">
                <strong>{i.name}</strong>
                <span className="mlib-meta">{i.equipment_detail ?? EQUIP[i.equipment]}{i.level && i.level !== 'Unrated' ? ` · ${i.level}` : ''}</span>
                {i.animated || i.video ? <span className="mlib-tgt"><span className="tg demo">Demo</span></span> : null}
              </span>
              <Icon name="chevron" size={16} />
            </Link>
          </li>
        )
      })}
    </ol>
  )
}
