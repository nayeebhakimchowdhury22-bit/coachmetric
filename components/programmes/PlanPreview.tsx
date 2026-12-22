import Link from 'next/link'
import { rxParts, type Prescription } from '@/lib/app/plan'
import { applyRx, PHASE_LABEL, weekTotals, type Mode, type Phase, type Plan, type RxRow } from '@/lib/app/weekly'
import { sessionMinutes, sessionTone } from '@/lib/app/programmes'
import { cap } from '@/lib/app/exercises'

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export type PreviewExercise = Prescription & { exercise_id: string; note: string | null; mode?: Mode; rx?: RxRow[] | null; alternatives: string[] }
export type Info = { name: string; muscle: string | null; href: string | null }

// A programme laid out to read: the chosen week, day by day, with every set, rep range, rest and effort target.
// Without a schedule it is simply the sessions in order. Used for templates and for the coach's own programmes.
export function PlanPreview({ base, sessions, plan, week, info, phases }: {
  base: string; sessions: { name: string; exercises: PreviewExercise[] }[]; plan: Plan; week: number; info: (id: string) => Info; phases: Record<Phase, string>
}) {
  const weeks = plan.weeks
  const w = weeks?.[week - 1] ?? null
  const cards = w ? [...w.days].sort((a, b) => a.day - b.day).map((d) => ({ key: `${d.day}`, when: DAY[d.day - 1]!, n: d.session - 1, rx: d.rx }))
    : sessions.map((_, i) => ({ key: `s${i}`, when: `Session ${i + 1}`, n: i, rx: 0 }))
  const t = w ? weekTotals(w, sessions) : null
  return (
    <section className="pv-plan" aria-labelledby="pv-h">
      <h2 id="pv-h" className={weeks ? undefined : 'sr'}>{weeks ? 'Week by week' : 'Sessions'}</h2>
      {weeks && w ? (
        <>
          <nav className="pv-weeks" aria-label="Choose a week">
            {weeks.map((x, i) => (
              <Link key={i} href={`${base}?week=${i + 1}`} scroll={false} aria-current={i + 1 === week ? 'page' : undefined}>
                <span className="pv-wn">Week {i + 1}</span><span className="pv-wp">{PHASE_LABEL[x.phase]}</span>
              </Link>
            ))}
          </nav>
          <p className="pv-phase"><strong>{PHASE_LABEL[w.phase]}.</strong> {phases[w.phase]}</p>
          <p className="small muted pv-tot">{w.days.length} {w.days.length === 1 ? 'session' : 'sessions'} · {t!.sets} working sets{t!.cardio ? ` · ${t!.cardio} min cardio` : ''}. Days are an example week; they move with the start date you choose.</p>
        </>
      ) : null}
      <div className="pv-days">
        {cards.map((c) => {
          const s = sessions[c.n]!
          const ex = s.exercises.map((e) => (c.rx ? applyRx(e, c.rx) : e))
          // A scheduled programme's own length covers warm-ups too, so the shorter lifting estimate is left out there.
          const m = w ? 0 : sessionMinutes(ex)
          return (
            <article key={c.key} className={`card pv-day st-${sessionTone(c.n)}`} aria-label={`${c.when}: ${s.name}`}>
              <header><span className="pv-when-l">{c.when}</span><h3>{s.name}</h3><span className="small muted">{ex.length} {ex.length === 1 ? 'exercise' : 'exercises'}{m ? ` · about ${m} min` : ''}</span></header>
              <ol>
                {ex.map((e, i) => {
                  const x = info(e.exercise_id)
                  return (
                    <li key={e.exercise_id + i}>
                      <span className="pv-ex">{x.href ? <Link href={x.href}>{x.name}</Link> : x.name}{x.muscle ? <span className="mtag sm">{cap(x.muscle)}</span> : null}</span>
                      <span className="pv-rx">{rxParts(e).join(' · ')}</span>
                      {e.note ? <span className="pv-note">{e.note}</span> : null}
                    </li>
                  )
                })}
              </ol>
            </article>
          )
        })}
      </div>
    </section>
  )
}
