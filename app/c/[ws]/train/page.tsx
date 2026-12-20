import { loadMyClient } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { sessionItems, STATUS_TEXT, type Planned } from '@/lib/app/calendar'
import { WorkoutLogger, type Session } from './WorkoutLogger'
import { toEditorExercise } from '@/lib/app/plan-rows'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import Link from 'next/link'
import { Figure } from '@/components/anatomy/Figure'
import { Icon } from '@/components/Icon'
import '@/app/library.css'
import { Photo } from '@/components/Photo'
import { programmePhoto } from '@/lib/photos'
import { catalogueVideo } from '@/lib/app/demo-video'
import { howTo } from '@/lib/app/howto'
import { motionIndex } from '@/lib/app/motion-data'
import { toneOf, cap } from '@/lib/app/exercises'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function ClientTrain({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ session?: string }> }) {
  const { ws } = await params
  const { session: chosen } = await searchParams
  const { supabase, today, client } = await loadMyClient(ws)

  const { data: assignment } = await supabase.from('programme_assignments')
    .select('version_id, starts_on, programme_versions(version, programmes(id, name))')
    .eq('client_id', client.id).lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`)
    .order('starts_on', { ascending: false }).limit(1).maybeSingle()

  const { data: logs, error } = await supabase.from('workout_logs')
    .select('id, local_date, session_id, version_id, programme_sessions(name), set_logs(exercise_id, set_number, kg, reps, warmup, substitute_for)')
    .eq('client_id', client.id).order('local_date', { ascending: false }).order('completed_at', { ascending: false }).limit(30)
  if (error) throw new Error('load_failed')
  const mon = weekStart(today)
  const [planned, weekLogs, motion, { data: s }] = await Promise.all([
    supabase.rpc('calendar_sessions', { ws, client: client.id, from_d: mon, to_d: addDays(mon, 6) }),
    supabase.from('workout_logs').select('id, client_id, session_id, local_date').eq('client_id', client.id).gte('local_date', mon).lte('local_date', addDays(mon, 6)).limit(50),
    motionIndex(supabase, ws),
    assignment
      ? supabase.from('programme_sessions')
        .select('id, name, position, session_exercises(exercise_id, position, sets, rep_low, rep_high, start_kg, load_unit, effort_kind, effort, rest_seconds, tempo, alternatives, note)')
        .eq('version_id', assignment.version_id).order('position')
      : Promise.resolve({ data: null }),
  ])
  // Only the exercises this page shows: the plan, its alternatives and recent workouts.
  const needed = [...new Set([
    ...(s ?? []).flatMap((x) => x.session_exercises.flatMap((r) => [r.exercise_id as string, ...((r.alternatives ?? []) as string[])])),
    ...(logs ?? []).flatMap((l) => l.set_logs.flatMap((x) => [x.exercise_id as string, ...(x.substitute_for ? [x.substitute_for as string] : [])])),
  ])]
  const exercises: { id: string; name: string; cues: string | null; instructions: string | null; video_url: string | null; muscle_group: string | null; equipment: string | null; equipment_detail: string | null; category: string | null; catalogue_id: string | null; workspace_id: string | null }[] = []
  for (let i = 0; i < needed.length; i += 200) {
    const { data } = await supabase.from('exercises').select('id, name, cues, instructions, video_url, muscle_group, equipment, equipment_detail, category, catalogue_id, workspace_id').in('id', needed.slice(i, i + 200))
    exercises.push(...(data ?? []))
  }
  const demo = (id: string) => motion.get(id)?.asset ?? null
  const demoVideo = (id: string) => catalogueVideo(exercises.find((e) => e.id === id)?.catalogue_id)
  // The exercise's own cues, or, for a catalogue exercise with no words of its own, the cues for its kind of movement.
  const cuesFor = (id: string) => {
    const e = exercises.find((x) => x.id === id)
    if (!e) return null
    if (e.cues || e.instructions || e.workspace_id) return e.cues
    return howTo(e).cues.join('\n')
  }
  const week = sessionItems(((planned.data ?? []) as Planned[]).map((p) => ({ ...p, local_time: p.local_time.slice(0, 5) })),
    (weekLogs.data ?? []).map((l) => ({ ...l, session_name: null })), today).filter((i) => i.kind === 'session')
  const exName = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Exercise'
  const muscleOf = (id: string) => exercises.find((e) => e.id === id)?.muscle_group ?? null

  let sessions: Session[] = []
  let suggested = ''
  if (assignment) {
    // Pre-fill each exercise with the last weight used for it, otherwise the coach's starting weight.
    const lastKg = (exId: string) => {
      for (const l of logs ?? []) {
        const top = l.set_logs.filter((x) => x.exercise_id === exId).sort((a, b) => b.set_number - a.set_number)[0]
        if (top) return Number(top.kg)
      }
      return null
    }
    // The previous result: the working sets from the newest workout with this exercise.
    const lastResult = (exId: string) => {
      for (const l of logs ?? []) {
        const sets = l.set_logs.filter((x) => x.exercise_id === exId && !x.warmup && x.reps > 0).sort((a, b) => a.set_number - b.set_number)
        if (sets.length) return { date: l.local_date as string, sets: sets.map((x) => ({ kg: Number(x.kg), reps: x.reps })) }
      }
      return null
    }
    const info = (id: string) => exercises.find((x) => x.id === id)
    sessions = (s ?? []).map((x) => ({
      id: x.id, name: x.name,
      exercises: [...x.session_exercises].sort((a, b) => a.position - b.position).map((row) => {
        const e = toEditorExercise(row)
        return {
          ...e, name: exName(e.exercise_id), muscle: info(e.exercise_id)?.muscle_group ?? null, equipment: info(e.exercise_id)?.equipment ?? null, cues: cuesFor(e.exercise_id), demo_video: demoVideo(e.exercise_id), video: info(e.exercise_id)?.video_url ?? null, motion: demo(e.exercise_id),
          kg: lastKg(e.exercise_id) ?? e.start_kg, last: lastResult(e.exercise_id),
          alternatives: e.alternatives.filter((a) => info(a)).map((a) => ({ id: a, name: exName(a), muscle: info(a)?.muscle_group ?? null, equipment: info(a)?.equipment ?? null, cues: cuesFor(a), demo_video: demoVideo(a), video: info(a)?.video_url ?? null, motion: demo(a), kg: lastKg(a), last: lastResult(a) })),
        }
      }),
    }))
    const last = logs?.find((l) => l.version_id === assignment.version_id)
    const idx = last ? (s ?? []).findIndex((x) => x.id === last.session_id) : -1
    suggested = sessions[(idx + 1) % Math.max(sessions.length, 1)]?.id ?? ''
  }
  const pv = assignment?.programme_versions as unknown as { version: number; programmes: { id: string; name: string } } | null

  return (
    <>
      <PageHeader title="Train" sub={assignment && sessions.length ? 'Pick a session, log each set as you go, then save.' : undefined} />
      <Link href={`/c/${ws}/train/library`} className="card libentry">
        <span className="libentry-fig" aria-hidden="true"><Figure view="front" className="fig-mini" state={(m) => (m === 'chest' ? 'primary' : m === 'shoulders' || m === 'triceps' ? 'secondary' : undefined)} /></span>
        <span className="libentry-text"><strong>Muscle map &amp; exercise library</strong><span>Tap a muscle to find exercises for it, with demonstrations.</span></span>
        <Icon name="chevron" size={18} />
      </Link>
      {pv && sessions.length ? (
        <section className="card progcard" aria-label="Your programme">
          <span className="progcover" aria-hidden="true"><Photo k={programmePhoto(pv.programmes.name, pv.programmes.id)} sizes="96px" /></span>
          <dl className="exfacts progfacts">
            <div className="fact big tn-used"><dt>Your programme</dt><dd>{pv.programmes.name}<span className="sub">Version {pv.version}</span></dd></div>
            <div className="fact tn-equip"><dt>Sessions</dt><dd>{sessions.length}<span className="sub">in this programme</span></dd></div>
            {week.length ? <div className="fact tn-core"><dt>This week</dt><dd>{week.filter((i) => i.status === 'done').length} of {week.length}<span className="sub">sessions done</span></dd></div> : null}
            <div className="fact tn-cat"><dt>Next up</dt><dd>{sessions.find((x) => x.id === suggested)?.name ?? sessions[0]!.name}</dd></div>
          </dl>
        </section>
      ) : null}
      {week.length ? (
        <section className="card" aria-labelledby="wk-plan">
          <h2 id="wk-plan" style={{ marginTop: 0 }}>This week</h2>
          <ul className="weekplan">{week.map((i) => (
            <li key={i.key} className={`st-${i.status}`}>
              <span><strong>{label(i.date)}</strong>{i.time ? ` · ${i.time}` : ''} · {i.title}{i.note ? <span className="small muted"> ({i.note})</span> : null}</span>
              <span className={`pill${i.status === 'missed' ? ' warn' : i.status === 'upcoming' ? ' grey' : ''}`}>{STATUS_TEXT[i.status]}</span>
            </li>
          ))}</ul>
        </section>
      ) : null}
      {!assignment || !sessions.length ? (
        <div className="card"><EmptyState photo="strength" title="No programme yet">Your coach hasn&apos;t given you a programme yet. It will appear here.</EmptyState></div>
      ) : client.archived_at ? (
        <p className="card notice">Training logs are paused for your account.</p>
      ) : (
        <WorkoutLogger ws={ws} today={today} sessions={sessions} suggested={suggested} chosen={chosen} />
      )}
      <h2>Recent workouts</h2>
      {!logs?.length ? <p className="empty">Your logged workouts will appear here.</p> : null}
      <div className="wlist">
        {logs?.slice(0, 10).map((l) => {
          const byEx = new Map<string, { set_number: number; kg: number; reps: number }[]>()
          const insteadOf = new Map(l.set_logs.filter((s) => s.substitute_for).map((s) => [s.exercise_id, s.substitute_for as string]))
          for (const s of l.set_logs) byEx.set(s.exercise_id, [...(byEx.get(s.exercise_id) ?? []), { set_number: s.set_number, kg: Number(s.kg), reps: s.reps }])
          return (
            <details className="card" key={l.id}>
              <summary><span className="wdate">{label(l.local_date)}</span> <span>{(l.programme_sessions as unknown as { name: string } | null)?.name}</span><span className="small muted wcount">{byEx.size} exercise{byEx.size === 1 ? '' : 's'} · {l.set_logs.length} sets</span></summary>
              <table><tbody>
                {[...byEx].map(([ex, sets]) => (
                  <tr key={ex}><th scope="row">{muscleOf(ex) ? <span className={`mtag sm tn-${toneOf(muscleOf(ex)!)}`}>{cap(muscleOf(ex)!)}</span> : null} {exName(ex)}{insteadOf.has(ex) ? <span className="small muted"> (instead of {exName(insteadOf.get(ex)!)})</span> : null}</th><td>{sets.sort((a, b) => a.set_number - b.set_number).map((s) => `${s.kg}×${s.reps}`).join(', ')}</td></tr>
                ))}
              </tbody></table>
            </details>
          )
        })}
      </div>
    </>
  )
}
