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
        <div className="tn-used"><b>{logged}<span className="small muted">/{r.days}</span></b><span>Days logged</span></div>
        <div className="tn-equip"><b>{workouts.count ?? 0}</b><span>Workouts</span></div>
        <div className="tn-core"><b>{aSteps === null ? '–' : Math.round(aSteps).toLocaleString('en-GB')}</b><span>Average steps</span></div>
        <div className="tn-cat"><b>{aSleep === null ? '–' : `${aSleep.toFixed(1)} h`}</b><span>Average sleep</span></div>
      </div>
      {(() => {
        // Only metrics with something logged in the period get a chart; the rest share one line, so the page
        // isn't a stack of empty boxes for things the client doesn't track yet.
        const has = (x: { points: { v: number | null }[] }) => x.points.some((pt) => pt.v !== null)
        const charts = [
          ...(daily.weightOn ? [{ k: 'Body weight', show: has(w), el: <Series name="Weight" unit={weightUnit(units)} dp={1} kind="line" avg7 headline="trend" points={w.points} prev={w.prev} periodName={period} empty="No weigh-ins in this period." /> }] : []),
          { k: 'Steps', show: has(st), el: <Series name="Steps" unit="steps" dp={0} kind="bar" points={st.points} prev={st.prev} periodName={period} empty="No steps logged in this period." /> },
          { k: 'Sleep', show: has(sl), el: <Series name="Sleep" unit="h" dp={1} kind="bar" points={sl.points} prev={sl.prev} periodName={period} empty="No sleep logged in this period." /> },
          { k: 'Energy', scale: true, show: has(en), el: <Series name="Energy" unit="" dp={1} kind="line" domain={[1, 5]} defaultGran="week" points={en.points} prev={en.prev} periodName={period} empty="No energy ratings in this period." /> },
          { k: 'Hunger', scale: true, show: has(hu), el: <Series name="Hunger" unit="" dp={1} kind="line" domain={[1, 5]} defaultGran="week" points={hu.points} prev={hu.prev} periodName={period} empty="No hunger ratings in this period." /> },
        ]
        const empty = charts.filter((c) => !c.show).map((c) => c.k)
        const list = (a: string[]) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`
        return (
          <>
            {charts.some((c) => c.show) ? (
              <div className="chartpair">
                {charts.filter((c) => c.show).map((c) => (
                  <section className="card panel" key={c.k}>
                    <div className="panelbar"><h2>{c.k}</h2>{'scale' in c ? <span className="small muted">1 low to 5 high</span> : null}</div>
                    <div className="chartbox">{c.el}</div>
                  </section>
                ))}
              </div>
            ) : null}
            {empty.length ? (
              <p className="card notice small">Nothing logged for {list(empty)} {period}. <Link className="link" href={`/c/${ws}#daily`}>Fill in today&apos;s log</Link> and the chart{empty.length === 1 ? '' : 's'} will appear here.</p>
            ) : null}
          </>
        )
      })()}
      <ProgressTables metrics={p.metrics} training={p.training} units={units} today={today} showWeight={daily.weightOn} />
    </>
  )
}
