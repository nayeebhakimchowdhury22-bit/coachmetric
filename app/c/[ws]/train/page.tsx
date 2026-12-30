import { loadMyClient } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { sessionItems, STATUS_TEXT, type Planned } from '@/lib/app/calendar'
import { WorkoutLogger, type Session } from './WorkoutLogger'
import { RX_COLS, toEditorExercise, type ExerciseRow } from '@/lib/app/plan-rows'
import { loadDays } from '@/lib/app/plan-data'
import { doneText, wasDone } from '@/lib/app/plan'
import { applyRx, endOf, rxNumberOn, weekOn, PHASE_LABEL } from '@/lib/app/weekly'
import { LIBRARY } from '@/lib/app/library'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import Link from 'next/link'
import { Figure } from '@/components/anatomy/Figure'
import { Icon } from '@/components/Icon'
import '@/app/library.css'
import { catalogueVideo } from '@/lib/app/demo-video'
import { howTo } from '@/lib/app/howto'
import { motionIndex } from '@/lib/app/motion-data'
import { toneOf, cap } from '@/lib/app/exercises'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function ClientTrain({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ session?: string; summary?: string }> }) {
  const { ws } = await params
  const { session: chosen, summary } = await searchParams
  const { supabase, today, client } = await loadMyClient(ws)

  const { data: assignment } = await supabase.from('programme_assignments')
    .select('version_id, starts_on, programme_versions(version, weeks, progression, programmes(id, name))')
    .eq('client_id', client.id).lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`)
    .order('starts_on', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle()

  const { data: logs, error } = await supabase.from('workout_logs')
    .select('id, local_date, session_id, version_id, programme_sessions(name), set_logs(exercise_id, set_number, kg, reps, seconds, warmup, substitute_for)')
    .eq('client_id', client.id).order('local_date', { ascending: false }).order('completed_at', { ascending: false }).limit(30)
  if (error) throw new Error('load_failed')
  const mon = weekStart(today)
  const [planned, weekLogs, motion, { data: sRaw }, days] = await Promise.all([
    supabase.rpc('calendar_sessions', { ws, client: client.id, from_d: mon, to_d: addDays(mon, 6) }),
    supabase.from('workout_logs').select('id, client_id, session_id, local_date').eq('client_id', client.id).gte('local_date', mon).lte('local_date', addDays(mon, 6)).limit(50),
    motionIndex(supabase, ws),
    assignment
      ? supabase.from('programme_sessions')
        .select(`id, name, position, session_exercises(${RX_COLS})`)
        .eq('version_id', assignment.version_id).order('position')
      : Promise.resolve({ data: null }),
    assignment ? loadDays(supabase, assignment.version_id) : Promise.resolve([]),
  ])
  const s = sRaw as unknown as { id: string; name: string; position: number; session_exercises: (ExerciseRow & { position: number })[] }[] | null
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
  const plannedRows = (planned.data ?? []) as Planned[]
  const pv = (assignment?.programme_versions ?? null) as unknown as { version: number; weeks: number | null; progression: string | null; programmes: { id: string; name: string } } | null
  const week = sessionItems(plannedRows.map((p) => ({ ...p, local_time: p.local_time.slice(0, 5) })),
    (weekLogs.data ?? []).map((l) => ({ ...l, session_name: null })), today).filter((i) => i.kind === 'session')
  const exName = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Exercise'
  const muscleOf = (id: string) => exercises.find((e) => e.id === id)?.muscle_group ?? null

  let sessions: Session[] = []
  let suggested = ''
  if (assignment) {
    // Pre-fill each exercise with the last weight used for it, otherwise the coach's starting weight.
    const lastKg = (exId: string) => {
      for (const l of logs ?? []) {
        const top = l.set_logs.filter((x) => x.exercise_id === exId && !x.seconds).sort((a, b) => b.set_number - a.set_number)[0]
        if (top) return Number(top.kg)
      }
      return null
    }
    // The previous result: the working sets from the newest workout with this exercise.
    const lastResult = (exId: string) => {
      for (const l of logs ?? []) {
        const sets = l.set_logs.filter((x) => x.exercise_id === exId && !x.warmup && wasDone(x)).sort((a, b) => a.set_number - b.set_number)
        if (sets.length) return { date: l.local_date as string, sets: sets.map((x) => ({ kg: Number(x.kg), reps: x.reps, seconds: x.seconds as number | null })) }
      }
      return null
    }
    // Every earlier workout with this exercise, oldest first, by its heaviest working set: the line behind "last time".
    const historyOf = (exId: string) => (logs ?? []).flatMap((l) => {
      const sets = l.set_logs.filter((x) => x.exercise_id === exId && !x.warmup && wasDone(x)).sort((a, b) => a.set_number - b.set_number)
      if (!sets.length) return []
      const top = [...sets].sort((a, b) => Number(b.kg) - Number(a.kg) || b.reps - a.reps || Number(b.seconds ?? 0) - Number(a.seconds ?? 0))[0]!
      return [{ date: l.local_date as string, top: { kg: Number(top.kg), reps: top.reps, seconds: top.seconds as number | null }, sets: sets.map((x) => ({ kg: Number(x.kg), reps: x.reps, seconds: x.seconds as number | null })) }]
    }).reverse()
    const info = (id: string) => exercises.find((x) => x.id === id)
    // A scheduled programme: each session shows this week's numbers. A session planned for today counts as the
    // week it was planned in, so one moved over a weekend keeps its own numbers.
    const numberFor = (sid: string) => {
      if (!pv?.weeks) return 0
      return rxNumberOn(days, sid, assignment.starts_on, pv.weeks, today, plannedRows.find((x) => x.session_id === sid && x.local_date === today)?.original_date)
    }
    sessions = (s ?? []).map((x) => ({
      id: x.id, name: x.name,
      exercises: [...x.session_exercises].sort((a, b) => a.position - b.position).map((row) => {
        const { rx: _rx, ...e } = applyRx(toEditorExercise(row), numberFor(x.id))
        return {
          ...e, name: exName(e.exercise_id), muscle: info(e.exercise_id)?.muscle_group ?? null, equipment: info(e.exercise_id)?.equipment ?? null, cues: cuesFor(e.exercise_id), own_cues: !!info(e.exercise_id)?.workspace_id, demo_video: demoVideo(e.exercise_id), video: info(e.exercise_id)?.video_url ?? null, motion: demo(e.exercise_id),
          kg: lastKg(e.exercise_id) ?? e.start_kg, last: lastResult(e.exercise_id), history: historyOf(e.exercise_id),
          alternatives: e.alternatives.filter((a) => info(a)).map((a) => ({ id: a, name: exName(a), muscle: info(a)?.muscle_group ?? null, equipment: info(a)?.equipment ?? null, cues: cuesFor(a), own_cues: !!info(a)?.workspace_id, demo_video: demoVideo(a), video: info(a)?.video_url ?? null, motion: demo(a), kg: lastKg(a), last: lastResult(a), history: historyOf(a) })),
        }
      }),
    }))
    const last = logs?.find((l) => l.version_id === assignment.version_id)
    const idx = last ? (s ?? []).findIndex((x) => x.id === last.session_id) : -1
    suggested = sessions[(idx + 1) % Math.max(sessions.length, 1)]?.id ?? ''
    // With a schedule, what is planned comes first: today's session, then the next one this week, then one missed.
    if (pv?.weeks) {
      const open = week.filter((i) => i.status !== 'done')
      const pick = open.find((i) => i.status === 'today') ?? open.find((i) => i.status === 'upcoming') ?? open.at(-1)
      const row = pick && plannedRows.find((p) => `s:${p.rule_id}:${p.original_date}` === pick.key)
      if (row && sessions.some((x) => x.id === row.session_id)) suggested = row.session_id
    }
  }
  const now = pv?.weeks && assignment ? weekOn(assignment.starts_on, today, pv.weeks) : null
  const phase = now ? days.find((d) => d.week === now.week)?.phase ?? null : null

  // On a phone, a chosen session has the screen to itself (app/mobile.css).
  const focus = !!chosen && sessions.some((x) => x.id === chosen) && !client.archived_at

  return (
    <div className={`trainpage${focus ? ' focus' : ''}`}>
      <PageHeader title="Train" sub={assignment && sessions.length ? 'Pick a session, log each set as you go, then save.' : undefined} />
      <Link href={`/c/${ws}/train/library`} className="card libentry">
        <span className="libentry-fig" aria-hidden="true"><Figure view="front" className="fig-mini" state={(m) => (m === 'chest' ? 'primary' : m === 'shoulders' || m === 'triceps' ? 'secondary' : undefined)} /></span>
        <span className="libentry-text"><strong>Muscle map &amp; exercise library</strong><span>Tap a muscle to find exercises for it, with demonstrations.</span></span>
        <Icon name="chevron" size={18} />
      </Link>
      {pv && sessions.length ? (
        <section className="card progcard" aria-labelledby="prog-h">
          <header className="proghead">
            <p className="progeye">Your programme</p>
            <h2 id="prog-h">{pv.programmes.name}</h2>
            <p className="small muted">Version {pv.version}</p>
          </header>
          <dl className="progstats">
            {now ? <div><dt>Week</dt><dd className="tnum">{now.week} of {pv.weeks}</dd><dd className="sub">{now.state === 'after' ? 'programme finished' : phase ? `${PHASE_LABEL[phase]} week` : ''}</dd></div>
              : <div><dt>Sessions</dt><dd className="tnum">{sessions.length}</dd><dd className="sub">in this programme</dd></div>}
            {week.length ? <div><dt>This week</dt><dd className="tnum">{week.filter((i) => i.status === 'done').length} of {week.length}</dd><dd className="sub">sessions done</dd></div> : null}
            <div><dt>Next up</dt><dd>{sessions.find((x) => x.id === suggested)?.name ?? sessions[0]!.name}</dd></div>
          </dl>
          {now ? (
            <div className="progphase">
              <p className="small">{now.state === 'after' ? `You finished on ${label(endOf(assignment!.starts_on, pv.weeks!))}. Keep the last week's numbers until your coach sets what's next.` : phase ? LIBRARY.conventions.phases[phase] : null}</p>
              <details className="small"><summary>How to progress</summary>
                {pv.progression ? <p>{pv.progression}</p> : null}
                <p>{LIBRARY.conventions.effort}</p><p>{LIBRARY.conventions.warm_up}</p><p>{LIBRARY.conventions.adjustment}</p>
              </details>
            </div>
          ) : null}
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
        <WorkoutLogger key={focus ? chosen : 'list'} ws={ws} today={today} sessions={sessions} suggested={suggested} chosen={chosen} />
      )}
      <h2 className="trecent">Recent workouts</h2>
      {!logs?.length ? <p className="empty">Your logged workouts will appear here.</p> : null}
      <div className="wlist">
        {logs?.slice(0, 10).map((l) => {
          const byEx = new Map<string, { set_number: number; kg: number; reps: number; seconds: number | null }[]>()
          const insteadOf = new Map(l.set_logs.filter((s) => s.substitute_for).map((s) => [s.exercise_id, s.substitute_for as string]))
          for (const s of l.set_logs) byEx.set(s.exercise_id, [...(byEx.get(s.exercise_id) ?? []), { set_number: s.set_number, kg: Number(s.kg), reps: s.reps, seconds: s.seconds }])
          return (
            <details className="card" key={l.id} id={`w-${l.id}`} open={l.id === summary || undefined}>
              <summary><span className="wdate">{label(l.local_date)}</span> <span>{(l.programme_sessions as unknown as { name: string } | null)?.name}</span><span className="small muted wcount">{byEx.size} exercise{byEx.size === 1 ? '' : 's'} · {l.set_logs.length} sets</span></summary>
              <table><tbody>
                {[...byEx].map(([ex, sets]) => (
                  <tr key={ex}><th scope="row">{muscleOf(ex) ? <span className={`mtag sm tn-${toneOf(muscleOf(ex)!)}`}>{cap(muscleOf(ex)!)}</span> : null} {exName(ex)}{insteadOf.has(ex) ? <span className="small muted"> (instead of {exName(insteadOf.get(ex)!)})</span> : null}</th><td>{sets.sort((a, b) => a.set_number - b.set_number).map((s) => (s.seconds ? doneText(s) : `${s.kg}×${s.reps}`)).join(', ')}</td></tr>
                ))}
              </tbody></table>
            </details>
          )
        })}
      </div>
    </div>
  )
}
