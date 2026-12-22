'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usableWorkout } from '@/app/c/[ws]/train/library/workout-link'
import { sessionSize, splitSessionName } from '@/lib/app/session-name'

export type WorkoutState = { kind: 'planned' | 'next' | 'done'; session: string; when: string; href: string; after?: string | null }
  | { kind: 'error' } | { kind: 'quiet' }
export type SessionInfo = Record<string, { name: string; exercises: number; sets: number }>

const doneCount = (ws: string, id: string) => {
  try { const d = JSON.parse(localStorage.getItem(`cm-workout-done:${ws}:${id}`) ?? '[]'); return Array.isArray(d) ? new Set(d).size : 0 } catch { return 0 }
}

// The phone's workout surface on Today: the planned or next session and one button. A session left part-way on this
// phone comes first, with the sets really logged so far. With nothing to train today the card stays away and the
// Daily log leads.
export function WorkoutCard({ ws, state, sessions }: { ws: string; state: WorkoutState; sessions: SessionInfo }) {
  const [live, setLive] = useState<{ id: string; done: number } | null>(null)
  useEffect(() => {
    const id = usableWorkout(ws)
    setLive(id && sessions[id] ? { id, done: doneCount(ws, id) } : null)
  }, [ws, sessions])

  if (!live && state.kind === 'quiet') return null
  if (!live && state.kind === 'error') {
    return <section className="wk ph-only" aria-labelledby="wk-t"><h2 id="wk-t" className="wk-t">Your workout didn&apos;t load</h2><p className="wk-m">Your plan is safe. Check your connection and try again.</p><Link className="btn wk-go" href={`/c/${ws}/train`}>Open Train</Link></section>
  }
  const id = live ? live.id : (state as { session: string }).session
  const s = sessions[id]
  if (!s) return null
  const { day, title } = splitSessionName(s.name)
  const st = state as Extract<WorkoutState, { session: string }>
  const when = live ? 'In progress' : st.when
  return (
    <section className={`wk ph-only${live ? ' live' : ` ${st.kind}`}`} aria-labelledby="wk-t">
      <p className="wk-e">{day ? `${day} / ` : ''}{when}</p>
      <h2 id="wk-t" className="wk-t">{title}</h2>
      <p className="wk-m">{live ? `${live.done} of ${s.sets} sets logged` : sessionSize(s.exercises, s.sets)}</p>
      <Link className={`btn wk-go${!live && st.kind === 'done' ? ' secondary' : ''}`} href={live ? `/c/${ws}/train?session=${live.id}` : st.href}>{live ? 'Resume workout' : st.kind === 'done' ? 'View summary' : 'Start workout'}</Link>
      {!live && st.after ? <p className="wk-after">{st.after}</p> : null}
    </section>
  )
}
