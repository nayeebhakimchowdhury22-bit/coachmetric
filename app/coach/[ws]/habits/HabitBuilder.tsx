'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveHabit, archiveHabit, type HabitInput } from '@/app/actions/habits'
import { HabitControl } from '@/components/HabitControl'
import { HabitWeek } from '@/components/HabitWeek'
import { TIERS, ruleText, hhmm, toMinutes, week, type Rule } from '@/lib/app/habits'

type Initial = { id: string | null; name: string; kind: HabitInput['kind']; unit: string; lo: number | null; hi: number | null; perWeek: number | null; tier: HabitInput['tier']; cue: string; metric: HabitInput['metric'] }
export const BLANK: Initial = { id: null, name: '', kind: 'yesno', unit: '', lo: null, hi: null, perWeek: null, tier: 'foundation', cue: '', metric: null }

// Builder with a live phone preview: the actual control, the cue and the week markers the client sees.
export function HabitBuilder({ ws, initial, today }: { ws: string; initial: Initial; today: string }) {
  const router = useRouter()
  const [h, setH] = useState(initial)
  const [lo, setLo] = useState(initial.lo === null ? '' : initial.kind === 'time' ? hhmm(initial.lo) : String(initial.lo))
  const [hi, setHi] = useState(initial.hi === null ? '' : initial.kind === 'time' ? hhmm(initial.hi) : String(initial.hi))
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const parse = (s: string) => (s.trim() === '' ? null : h.kind === 'time' ? toMinutes(s) : Number(s))
  const rule: Rule = { kind: h.kind, lo: h.kind === 'yesno' ? null : parse(lo), hi: h.kind === 'yesno' ? null : parse(hi), per_week: h.perWeek, unit: h.unit || null }
  const demo = week(today, today, { starts_on: '2000-01-01', ends_on: null, locked: false }, rule, [], [])
  const save = () => start(async () => {
    setMsg(null)
    try {
      const r = await saveHabit(ws, h.id, { ...h, lo: rule.lo, hi: rule.hi, metric: h.kind === 'number' ? h.metric : null })
      if (!r.ok) return setMsg(r.error)
      setMsg('Saved.'); if (!h.id) { setH(BLANK); setLo(''); setHi('') } router.refresh()
    } catch { setMsg("We couldn't save that. Try again.") }
  })
  return (
    <div className="split">
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="grid2">
          <div><label htmlFor="h-name">Habit</label><input id="h-name" maxLength={60} required value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} placeholder="For example, Lights out by 22:30" /></div>
          <div><label htmlFor="h-tier">Tier</label><select id="h-tier" value={h.tier} onChange={(e) => setH({ ...h, tier: e.target.value as Initial['tier'] })}>{TIERS.map((t) => <option key={t.k} value={t.k}>{t.label}</option>)}</select></div>
          <div><label htmlFor="h-kind">Client answers with</label>
            <select id="h-kind" value={h.kind} disabled={!!h.id} onChange={(e) => { setH({ ...h, kind: e.target.value as Initial['kind'], metric: null }); setLo(''); setHi('') }}>
              <option value="yesno">Yes or no</option><option value="number">A number</option><option value="scale">A 1 to 10 scale</option><option value="time">A time of day</option>
            </select></div>
          <div><label htmlFor="h-freq">How often</label>
            <select id="h-freq" value={h.perWeek ?? 0} onChange={(e) => setH({ ...h, perWeek: Number(e.target.value) || null })}>
              <option value={0}>Every day</option>{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'day' : 'days'} a week</option>)}
            </select></div>
          {h.kind !== 'yesno' ? <>
            <div><label htmlFor="h-lo">{h.kind === 'time' ? 'From' : 'At least'}</label><input id="h-lo" type={h.kind === 'time' ? 'time' : 'number'} step="any" value={lo} onChange={(e) => setLo(e.target.value)} /></div>
            <div><label htmlFor="h-hi">{h.kind === 'time' ? 'Until' : 'At most'}</label><input id="h-hi" type={h.kind === 'time' ? 'time' : 'number'} step="any" value={hi} onChange={(e) => setHi(e.target.value)} /></div>
          </> : null}
          {h.kind === 'number' ? <>
            <div><label htmlFor="h-unit">Unit (optional)</label><input id="h-unit" maxLength={12} value={h.unit} onChange={(e) => setH({ ...h, unit: e.target.value })} placeholder="litres" /></div>
            <div><label htmlFor="h-metric">Fill in from</label><select id="h-metric" value={h.metric ?? ''} onChange={(e) => setH({ ...h, metric: (e.target.value || null) as Initial['metric'] })}>
              <option value="">The client logs it here</option><option value="steps">Their daily steps</option><option value="sleep_hours">Their sleep hours</option></select></div>
          </> : null}
        </div>
        {h.kind === 'time' ? <p className="small muted">A window can cross midnight, for example 22:30 until 06:00.</p> : null}
        <label htmlFor="h-cue">Cue (optional, shown to the client)</label>
        <input id="h-cue" maxLength={140} value={h.cue} onChange={(e) => setH({ ...h, cue: e.target.value })} placeholder="A short prompt, for example: phone charges in the kitchen" />
        <p><button className="btn" type="submit" disabled={pending}>{h.id ? 'Save habit' : 'Create habit'}</button> <span role="status" className="small">{msg}</span></p>
      </form>
      <div>
        <p className="small muted" style={{ marginTop: 0 }}>What your client sees</p>
        <div className="phonepreview" aria-label="Preview">
          <strong>{h.name || 'Your habit'}</strong>
          {h.cue ? <p className="small" style={{ margin: '2px 0 0' }}>{h.cue}</p> : null}
          <p className="small muted" style={{ margin: '2px 0 6px' }}>{ruleText(rule)}</p>
          <HabitWeek markers={demo.markers} rule={rule} done={demo.done} due={demo.due} />
          {h.metric ? <p className="small muted">Fills in from their {h.metric === 'steps' ? 'steps' : 'sleep'}.</p> : <HabitControl rule={rule} value={null} name={h.name || 'Habit'} preview />}
        </div>
      </div>
    </div>
  )
}

export function ArchiveHabit({ ws, id, archived }: { ws: string; id: string; archived: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <span>
      <button type="button" className="btn small secondary" disabled={pending} onClick={() => start(async () => {
        try { const r = await archiveHabit(ws, id, !archived); if (!r.ok) return setMsg(r.error); router.refresh() } catch { setMsg("We couldn't save that.") }
      })}>{archived ? 'Restore' : 'Archive'}</button> <span role="status" className="small">{msg}</span>
    </span>
  )
}
