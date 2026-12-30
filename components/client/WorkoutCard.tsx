'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usableWorkout } from '@/app/c/[ws]/train/library/workout-link'
import { sessionSize, splitSessionName } from '@/lib/app/session-name'
import { SetLine } from './SetLine'

export type WorkoutState =
  | { kind: 'planned' | 'next'; session: string; when: string; href: string; after?: string | null }
  | { kind: 'done'; session: string; when: string; href: string; after?: string | null; sets: number; of: number; logged: number[]; line: string | null }
  // Nothing to train today: the next planned session, and the weekly check-in when it is due.
  | { kind: 'rest'; next: string | null; when: string | null; href: string; cta: { href: string; text: string; sub: string } | null }
  | { kind: 'empty'; text: string } | { kind: 'error' } | { kind: 'quiet' }
export type SessionInfo = Record<string, { name: string; exercises: number; sets: number; per?: number[] }>

const doneSets = (ws: string, id: string): number[] => {
  try { const d = JSON.parse(localStorage.getItem(`cm-workout-done:${ws}:${id}`) ?? '[]'); return Array.isArray(d) ? [...new Set(d.filter((n) => Number.isInteger(n)))] as number[] : [] } catch { return [] }
}

// The phone's session header on Today and Train: what am I training, and one button. A session left part-way on this
// phone comes first, with the sets really logged so far.
export function WorkoutCard({ ws, state, sessions }: { ws: string; state: WorkoutState; sessions: SessionInfo }) {
  const [live, setLive] = useState<{ id: string; done: number[] } | null>(null)
  useEffect(() => {
    const id = usableWorkout(ws)
    setLive(id && sessions[id] ? { id, done: doneSets(ws, id) } : null)
  }, [ws, sessions])

  if (!live) {
    if (state.kind === 'quiet') return null
    if (state.kind === 'error') return <section className="wk ph-only" aria-labelledby="wk-t"><h2 id="wk-t" className="wk-t">Your workout didn&apos;t load</h2><p className="wk-m">Your plan is safe. Check your connection and try again.</p><Link className="btn wk-go" href={`/c/${ws}/train`}>Open Train</Link></section>
    if (state.kind === 'empty') return <section className="wk ph-only empty" aria-labelledby="wk-t"><h2 id="wk-t" className="wk-t">Your plan is on its way</h2><p className="wk-m">{state.text}</p></section>
    if (state.kind === 'rest') {
      return (
        <section className="wk ph-only rest" aria-labelledby="wk-t">
          <h2 id="wk-t" className="wk-t">Rest day</h2>
          <Link className="wk-next" href={state.href}>{state.next ? <>Next: <strong>{state.next}</strong>{state.when ? `, ${state.when}` : ''}</> : 'Nothing planned today. See your plan.'}</Link>
          {state.cta ? <><Link className="btn wk-go" href={state.cta.href}>{state.cta.text}</Link><p className="wk-after">{state.cta.sub}</p></> : null}
        </section>
      )
    }
  }
  const id = live ? live.id : (state as { session: string }).session
  const s = sessions[id]
  if (!s) return null
  const { day, title } = splitSessionName(s.name)
  const st = state as Extract<WorkoutState, { session: string }>
  const per = s.per ?? [s.sets]
  const isDone = !live && st.kind === 'done'
  const meta = live ? `${live.done.length} of ${s.sets} sets logged` : st.kind === 'done' ? `${st.when} · ${st.sets} of ${st.of} sets` : `${st.when} · ${sessionSize(s.exercises, s.sets)}`
  return (
    <section className={`wk ph-only${live ? ' live' : ` ${st.kind}`}`} aria-labelledby="wk-t">
      <h2 id="wk-t" className="wk-t">{title}</h2>
      <p className="wk-m">{day ? `${day} · ` : ''}{live ? 'In progress · ' : ''}{meta}</p>
      <SetLine sets={per} done={live ? live.done : st.kind === 'done' ? st.logged : []} />
      {isDone && st.kind === 'done' && st.line ? <p className="wk-line">{st.line}</p> : null}
      <Link className={`btn wk-go${isDone ? ' secondary' : ''}`} href={live ? `/c/${ws}/train?session=${live.id}` : st.href}>{live ? 'Resume workout' : isDone ? 'View summary' : 'Start workout'}</Link>
      {!live && st.after ? <p className="wk-after">{st.after}</p> : null}
    </section>
  )
}
