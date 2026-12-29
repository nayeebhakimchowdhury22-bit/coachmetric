import Link from 'next/link'
import { addDays } from '@/lib/domain/dates'
import { weightUnit } from '@/lib/domain/units'
import { loadProgress } from '@/lib/app/progress'
import { loadDaily, dailyPoints } from '@/lib/app/client-series'
import { ProgressTables } from '@/components/Progress'
import { Series } from '@/components/charts/Series'
import { PhotoCompare, type PhotoRow } from '@/components/PhotoCompare'
import { NUTRIENTS } from '@/lib/app/nutrition'
import { intakePoints, loadIntake } from '@/lib/app/intake-days'
import type { Ctx } from './ctx'

export const RANGES = [{ k: '4', days: 28, label: '4 weeks' }, { k: '12', days: 84, label: '12 weeks' }, { k: '26', days: 182, label: '6 months' }, { k: '52', days: 364, label: '12 months' }] as const

export async function ProgressTab({ supabase, ws, id, row, today, units, range, photo, nutrition }: Ctx) {
  const r = RANGES.find((x) => x.k === range) ?? RANGES[1]
  const from = addDays(today, -(r.days - 1)), prevFrom = addDays(from, -r.days)
  const [daily, progress, photos, intake] = await Promise.all([loadDaily(supabase, id, prevFrom, today), loadProgress(supabase, id, today, Math.min(26, Math.ceil(r.days / 7))),
    supabase.from('progress_photos').select('id, local_date, pose').eq('client_id', id).order('local_date', { ascending: false }).limit(600),
    nutrition ? loadIntake(supabase, id, from, today) : null])
  // Charts start when the client joined, or at their first entry if imported history goes back further.
  const first = [...daily.obs.values()].flatMap((m) => [...m.keys()]).filter((d) => d >= from).sort()[0]
  const anchor = first && first < row.joined ? first : row.joined
  const start = anchor > from ? anchor : from
  const series = (key: string) => {
    const cur = dailyPoints(daily, key, start, today, units)
    const before = dailyPoints(daily, key, addDays(start, -cur.length), addDays(start, -1), units).map((p) => p.v)
    return { points: cur, prev: before.some((v) => v !== null) ? before : undefined }
  }
  const period = `over the last ${r.label}`
  const base = `/coach/${ws}/clients/${id}?tab=progress`
  const w = series('weight'), st = series('steps'), sl = series('sleep_hours'), en = series('energy'), hu = series('hunger')

  return (
    <div className="progresstab">
      <div className="tabbar">
        <nav className="segl" aria-label="Period">
          {RANGES.map((x) => <Link key={x.k} href={x.k === '12' ? base : `${base}&range=${x.k}`} aria-current={x.k === r.k ? 'page' : undefined}>{x.label}</Link>)}
        </nav>
        <span className="small muted">{anchor > from ? `${anchor === row.joined ? 'Since they joined on' : 'Since their first entry on'} ${new Date(anchor + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : `Last ${r.label}`}. Missing days are left out of every average.</span>
      </div>
      {daily.weightOn ? (
        <section className="card panel">
          <div className="panelbar"><h2>Body weight</h2></div>
          <div className="chartbox"><Series name="Weight" unit={weightUnit(units)} dp={1} kind="line" avg7 headline="trend" points={w.points} prev={w.prev} targetName="Phase plan" periodName={period} empty="No weigh-ins in this period." /></div>
        </section>
      ) : null}
      <div className="chartpair">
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
        {intake?.days.size ? NUTRIENTS.filter((n) => n.key === 'kcal' || n.key === 'protein_g').map((n) => (
          <section key={n.key} className="card panel">
            <div className="panelbar"><h2>{n.label}</h2><Link className="small" href={`/coach/${ws}/clients/${id}?tab=nutrition`}>All macros</Link></div>
            <div className="chartbox"><Series name={n.label} unit={n.unit} dp={0} kind="bar" points={intakePoints(intake, n.key, start, today)} periodName={period} empty={`No ${n.label.toLowerCase()} logged in this period.`} /></div>
          </section>
        )) : null}
      </div>
      <ProgressTables metrics={progress.metrics} training={progress.training} units={units} today={today} showWeight={daily.weightOn} />
      {photos.data?.length ? (
        <>
          <h2 className="sectitle" id="photos">Progress photos</h2>
          <PhotoCompare ws={ws} rows={photos.data as PhotoRow[]} base={range ? `${base}&range=${range}` : base} a={photo?.a} b={photo?.b} pose={photo?.pose} />
        </>
      ) : null}
    </div>
  )
}
