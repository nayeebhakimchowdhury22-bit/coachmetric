'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { assignHabit, changeAssignment } from '@/app/actions/habits'

export function AssignHabit({ ws, clientId, habits, today }: { ws: string; clientId: string; habits: { id: string; label: string }[]; today: string }) {
  const router = useRouter()
  const [habit, setHabit] = useState(habits[0]?.id ?? '')
  const [starts, setStarts] = useState(today)
  const [ends, setEnds] = useState('')
  const [perWeek, setPerWeek] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!habits.length) return <p className="small muted">Create a habit on the Habits page first.</p>
  return (
    <form onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      start(async () => {
        try {
          const r = await assignHabit(ws, clientId, { habit, starts, ends: ends || null, lo: null, hi: null, perWeek: perWeek || null })
          if (!r.ok) return setMsg(r.error)
          setMsg('Assigned.'); router.refresh()
        } catch { setMsg("We couldn't save that. Try again.") }
      })
    }}>
      <div className="grid2">
        <div><label htmlFor="ah-habit">Habit</label><select id="ah-habit" value={habit} onChange={(e) => setHabit(e.target.value)}>{habits.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}</select></div>
        <div><label htmlFor="ah-week">How often for this client</label><select id="ah-week" value={perWeek} onChange={(e) => setPerWeek(Number(e.target.value))}>
          <option value={0}>As the habit says</option>{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'day' : 'days'} a week</option>)}</select></div>
        <div><label htmlFor="ah-start">Starts</label><input id="ah-start" type="date" value={starts} onChange={(e) => setStarts(e.target.value)} required /></div>
        <div><label htmlFor="ah-end">Ends (optional)</label><input id="ah-end" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></div>
      </div>
      <p><button className="btn small" type="submit" disabled={pending}>Assign habit</button> <span role="status" className="small">{msg}</span></p>
    </form>
  )
}

export function AssignmentButtons({ ws, clientId, id, paused }: { ws: string; clientId: string; id: string; paused: boolean }) {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const run = (a: 'pause' | 'resume' | 'end') => start(async () => {
    try { const r = await changeAssignment(ws, clientId, id, a); if (!r.ok) return setMsg(r.error); router.refresh() } catch { setMsg("We couldn't save that.") }
  })
  return (
    <span className="small">
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => run(paused ? 'resume' : 'pause')}>{paused ? 'Resume' : 'Pause'}</button>{' '}
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => run('end')}>End</button> <span role="status">{msg}</span>
    </span>
  )
}
