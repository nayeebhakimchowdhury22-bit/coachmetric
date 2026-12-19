import Link from 'next/link'
import { loadMyClient } from '@/lib/app/context'
import { loadProgress } from '@/lib/app/progress'
import { loadDaily, dailyPoints } from '@/lib/app/client-series'
import { ProgressTables } from '@/components/Progress'
import { Series } from '@/components/charts/Series'
import { PageHeader } from '@/components/PageHeader'
import { addDays } from '@/lib/domain/dates'
import { weightUnit } from '@/lib/domain/units'

export const dynamic = 'force-dynamic'

const RANGES = [{ k: '4', days: 28, label: '4 weeks' }, { k: '12', days: 84, label: '12 weeks' }, { k: '26', days: 182, label: '6 months' }] as const

// The client's own trends, drawn with the same chart kit the coach sees on their profile.
// Missing days are gaps, never zeros. The weekly table stays underneath for exact numbers.
export default async function ClientProgress({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ range?: string }> }) {
  const { ws } = await params
  const { range } = await searchParams
  const { supabase, workspace, today, client } = await loadMyClient(ws)
  const r = RANGES.find((x) => x.k === range) ?? RANGES[0]
  const from = addDays(today, -(r.days - 1))
  const [p, daily, workouts] = await Promise.all([
    loadProgress(supabase, client.id, today, 8),
    loadDaily(supabase, client.id, addDays(from, -r.days), today),
    supabase.from('workout_logs').select('id', { count: 'exact', head: true }).eq('client_id', client.id).gte('local_date', from).lte('local_date', today),
  ])
  const units = workspace.units
  const series = (key: string) => {
    const cur = dailyPoints(daily, key, from, today, units)
    const before = dailyPoints(daily, key, addDays(from, -r.days), addDays(from, -1), units).map((x) => x.v)
    return { points: cur, prev: before.some((v) => v !== null) ? before : undefined }
  }
  const period = `over the last ${r.label}`
  const w = series('weight'), st = series('steps'), sl = series('sleep_hours'), en = series('energy'), hu = series('hunger')
  const avg = (pts: { v: number | null }[]) => { const v = pts.map((x) => x.v).filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
  const logged = new Set([...daily.obs.values()].flatMap((m) => [...m.keys()]).filter((d) => d >= from)).size
  const aSteps = avg(st.points), aSleep = avg(sl.points)
  const base = `/c/${ws}/progress`

  return (
    <>
      <PageHeader title="Progress" sub="Your trends, from what you log each day." />
      <nav className="segtabs" aria-label="Period">
        {RANGES.map((x) => <Link key={x.k} href={x.k === '4' ? base : `${base}?range=${x.k}`} aria-current={x.k === r.k ? 'page' : undefined}>{x.label}</Link>)}
      </nav>
      <div className="progresskpis" aria-label={`Summary ${period}`}>
        <div><b>{logged}<span className="small muted">/{r.days}</span></b><span>Days logged</span></div>
        <div><b>{workouts.count ?? 0}</b><span>Workouts</span></div>
        <div><b>{aSteps === null ? '–' : Math.round(aSteps).toLocaleString('en-GB')}</b><span>Average steps</span></div>
        <div><b>{aSleep === null ? '–' : `${aSleep.toFixed(1)} h`}</b><span>Average sleep</span></div>
      </div>
      <div className="chartpair">
        {daily.weightOn ? (
          <section className="card panel">
            <div className="panelbar"><h2>Body weight</h2></div>
            <div className="chartbox"><Series name="Weight" unit={weightUnit(units)} dp={1} kind="line" avg7 headline="trend" points={w.points} prev={w.prev} periodName={period} empty="No weigh-ins in this period." /></div>
          </section>
        ) : null}
        <section className="card panel">
          <div className="panelbar"><h2>Steps</h2></div>
          <div className="chartbox"><Series name="Steps" unit="steps" dp={0} kind="bar" points={st.points} prev={st.prev} periodName={period} empty="No steps logged in this period." /></div>
        </section>
        <section className="card panel">
          <div className="panelbar"><h2>Sleep</h2></div>
          <div className="chartbox"><Series name="Sleep" unit="h" dp={1} kind="bar" points={sl.points} prev={sl.prev} periodName={period} empty="No sleep logged in this period." /></div>
        </section>
        <section className="card panel">
          <div className="panelbar"><h2>Energy</h2><span className="small muted">1 low to 5 high</span></div>
          <div className="chartbox"><Series name="Energy" unit="" dp={1} kind="line" domain={[1, 5]} defaultGran="week" points={en.points} prev={en.prev} periodName={period} empty="No energy ratings in this period." /></div>
        </section>
        <section className="card panel">
          <div className="panelbar"><h2>Hunger</h2><span className="small muted">1 low to 5 high</span></div>
          <div className="chartbox"><Series name="Hunger" unit="" dp={1} kind="line" domain={[1, 5]} defaultGran="week" points={hu.points} prev={hu.prev} periodName={period} empty="No hunger ratings in this period." /></div>
        </section>
      </div>
      <ProgressTables metrics={p.metrics} training={p.training} units={units} today={today} showWeight={daily.weightOn} />
    </>
  )
}
