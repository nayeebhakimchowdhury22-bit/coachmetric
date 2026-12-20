import Link from 'next/link'
import { Series } from '@/components/charts/Series'
import { Overlay, type OverlayPair, type OverlaySeries } from '@/components/wearables/Overlay'
import { ProviderMark } from '@/components/wearables/ProviderMark'
import { WeekFigures } from '@/components/wearables/WeekFigures'
import { EmptyState } from '@/components/PageHeader'
import { fromKg, weightUnit } from '@/lib/domain/units'
import { METRIC, PROVIDER, isProvider, type MetricKey } from '@/lib/wearables/catalogue'
import { coverage, seriesFor, sources, weekDraft, weekFigures, withManual, type Day } from '@/lib/wearables/analytics'
import { ago, loadConnections, loadManual, loadPrefs, loadResolved, loadStepTargets, statusLabel } from '@/lib/wearables/data'
import { addDaysIso, daysBetween } from '@/lib/wearables/time'
import '@/app/wearables.css'
import type { Ctx } from './ctx'

export const WRANGES = [{ k: '7', days: 7, label: '7 days' }, { k: '14', days: 14, label: '14 days' }, { k: '30', days: 30, label: '30 days' },
  { k: '90', days: 90, label: '90 days' }, { k: '180', days: 182, label: '6 months' }, { k: '365', days: 365, label: '12 months' }] as const
const ISO = /^\d{4}-\d{2}-\d{2}$/
const STAGES: { k: MetricKey; c: string }[] = [{ k: 'sleep_deep', c: '#1f4e8c' }, { k: 'sleep_rem', c: '#5b8def' }, { k: 'sleep_light', c: '#a7c4f5' }, { k: 'sleep_awake', c: '#e8a33d' }]
const PAIRS: OverlayPair[] = [
  { key: 'sleep_recovery', label: 'Sleep and recovery', a: 'sleep', b: 'recovery', note: 'Sleep the night before against the device’s recovery or readiness score.' },
  { key: 'steps_weight', label: 'Steps and weight', a: 'steps', b: 'weight', note: 'Daily steps against weigh-ins.' },
  { key: 'load_recovery', label: 'Training load and recovery', a: 'load', b: 'recovery', note: 'Minutes of recorded training against recovery or readiness.' },
  { key: 'sleep_workouts', label: 'Sleep and completed workouts', a: 'sleep', b: 'done', note: 'Sleep against workouts the client logged in CoachMetric (1 = a workout that day).' },
  { key: 'rhr_baseline', label: 'Resting heart rate and baseline', a: 'rhr', b: 'rhr_base', note: 'Resting heart rate against its own 28-day average.' },
]

// One client's device data: what they chose to share, over a chosen period, with where each number came from.
export async function WearablesTab({ supabase, ws, id, client, today, units, range, wfrom, wto }: Ctx) {
  const custom = range === 'custom' && wfrom && wto && ISO.test(wfrom) && ISO.test(wto) && wfrom <= wto && wto <= today && daysBetween(wfrom, wto).length <= 400
  const r = WRANGES.find((x) => x.k === range) ?? WRANGES[2]
  const from = custom ? wfrom! : addDaysIso(today, -(r.days - 1)), to = custom ? wto! : today
  const dataFrom = addDaysIso(from, -28)
  const [conns, prefs, targets] = await Promise.all([loadConnections(supabase, ws, id), loadPrefs(supabase, ws, id), loadStepTargets(supabase, ws, today)])
  const [{ r: res, demo, count }, manualAll, done] = await Promise.all([
    loadResolved(supabase, ws, id, dataFrom, to, null, prefs),
    loadManual(supabase, ws, [id], dataFrom, to),
    supabase.from('workout_logs').select('local_date').eq('client_id', id).gte('local_date', from).lte('local_date', to).limit(2000),
  ])
  const base = `/coach/${ws}/clients/${id}?tab=wearables`
  const ranges = (
    <div className="wrange noprint">
      {WRANGES.map((x) => <Link key={x.k} href={x.k === '30' ? base : `${base}&range=${x.k}`} aria-current={!custom && x.k === r.k ? 'page' : undefined}>{x.label}</Link>)}
      <form action={`/coach/${ws}/clients/${id}`}>
        <input type="hidden" name="tab" value="wearables" /><input type="hidden" name="range" value="custom" />
        <label className="sr" htmlFor="wfrom">From</label><input id="wfrom" type="date" name="wfrom" defaultValue={from} max={today} />
        <label className="sr" htmlFor="wto">To</label><input id="wto" type="date" name="wto" defaultValue={to} max={today} />
        <button className="btn secondary small" type="submit">Show</button>
      </form>
    </div>
  )
  const shared = prefs.filter((p) => p.share_on && p.import_on).map((p) => p.metric_key)
  if (!conns.length && !count) {
    return <div>{ranges}<EmptyState icon="watch" title="No device data shared">{`${client.display_name} hasn’t connected a device, or hasn’t chosen to share its readings with you. They decide this in Connected devices, and can change it at any time.`}</EmptyState></div>
  }

  const man = manualAll.get(id) ?? {}
  const days = (m: MetricKey) => res.get(id)?.get(m)
  const steps = man.steps ? withManual(res, id, 'steps', man.steps) : days('steps')
  const sleep = man.sleep_hours ? withManual(res, id, 'sleep_total', man.sleep_hours, 1 / 60) : days('sleep_total')
  const weight = man.weight ? withManual(res, id, 'weight', man.weight) : days('weight')
  const recM: MetricKey = (days('recovery_score')?.size ?? 0) >= (days('readiness_score')?.size ?? 0) ? 'recovery_score' : 'readiness_score'
  const hrvM: MetricKey = (days('hrv_rmssd')?.size ?? 0) >= (days('hrv_sdnn')?.size ?? 0) ? 'hrv_rmssd' : 'hrv_sdnn'
  const target = targets.get(id) ?? null
  const dates = daysBetween(from, to)
  const pts = (d: Map<string, Day> | undefined, f: (v: number) => number = (v) => v, t?: number | null) =>
    seriesFor(d, from, to).map((p) => ({ k: p.d, v: p.v === null ? null : Math.round(f(p.v) * 100) / 100, ...(t ? { t } : {}) }))
  const period = custom ? `from ${from} to ${to}` : `over the last ${r.label}`
  const srcNote = (d: Map<string, Day> | undefined) => {
    const c = coverage(d, from, to), s = sources(d)
    return (
      <p className="small muted wsrc">
        {s.length ? s.map((p) => <span key={p} className="srcbadge"><ProviderMark provider={p} size="sm" /> {isProvider(p) ? PROVIDER[p].label : 'Entered by client'}</span>) : null}
        {' '}{c.have} of {c.of} days recorded.
      </p>
    )
  }
  const wf = units === 'imperial' ? (v: number) => fromKg(v, units) : (v: number) => v
  const chart = (title: string, d: Map<string, Day> | undefined, el: React.ReactNode, extra?: string) => (
    <section className="card panel">
      <div className="panelbar"><h2>{title}</h2>{extra ? <span className="small muted">{extra}</span> : null}</div>
      <div className="chartbox">{el}</div>
      {srcNote(d)}
    </section>
  )

  // Sleep composition: one stacked column per night from the provider that supplied total sleep.
  const comp = dates.map((d) => ({ d, parts: STAGES.map((s) => ({ ...s, v: days(s.k)?.get(d)?.value ?? null })) }))
  const compMax = Math.max(1, ...comp.map((c) => c.parts.reduce((a, p) => a + (p.v ?? 0), 0)))
  const hasComp = comp.some((c) => c.parts.some((p) => p.v !== null))

  // Overlay series, aligned day by day.
  const doneSet = new Set(((done.data ?? []) as { local_date: string }[]).map((w) => w.local_date))
  const rhrDays = days('resting_hr')
  const rhrBase = dates.map((d) => {
    const prior = daysBetween(addDaysIso(d, -28), addDaysIso(d, -1)).map((x) => rhrDays?.get(x)?.value).filter((v): v is number => typeof v === 'number')
    return prior.length >= 10 ? Math.round((prior.reduce((a, b) => a + b, 0) / prior.length) * 10) / 10 : null
  })
  const ov = (k: string, label: string, unit: string, dp: number, v: (number | null)[]): OverlaySeries => ({ key: k, label, unit, dp, v })
  const val = (d: Map<string, Day> | undefined, f: (v: number) => number = (v) => v) => dates.map((x) => { const v = d?.get(x)?.value; return v === null || v === undefined ? null : Math.round(f(v) * 10) / 10 })
  const overlay = [
    ov('sleep', 'Sleep', 'h', 1, val(sleep, (v) => v / 60)), ov('recovery', METRIC[recM].short, METRIC[recM].unit === '%' ? '%' : '', 0, val(days(recM))),
    ov('steps', 'Steps', '', 0, val(steps)), ov('weight', 'Weight', weightUnit(units), 1, val(weight, wf)),
    ov('load', 'Training', 'min', 0, val(days('workout_duration'))), ov('done', 'Workouts logged', '', 0, dates.map((d) => (doneSet.has(d) ? 1 : 0))),
    ov('rhr', 'Resting HR', 'bpm', 0, val(rhrDays)), ov('rhr_base', '28-day average', 'bpm', 1, rhrBase),
  ]

  // This week and the one before (Monday start).
  const dow = (new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7
  const weekStart = addDaysIso(today, -dow - 7) // the last full week
  const figs = weekFigures({ r: res, client: id, weekStart, stepTarget: target, manual: man })
  const draft = weekDraft(client.display_name, figs)

  return (
    <div className="wtab">
      {demo ? <p className="demoband" role="note"><b>Demo data.</b> These readings are synthetic and were never collected from a real device.</p> : null}
      {ranges}
      <section className="card panel">
        <div className="panelbar"><h2>Devices</h2><span className="small muted">Shared with you: {shared.length ? shared.map((m) => METRIC[m].short).join(', ') : 'nothing yet'}</span></div>
        <ul className="plain wconns">
          {conns.map((c) => (
            <li key={c.id}><ProviderMark provider={c.provider} /> <b>{PROVIDER[c.provider].label}</b> <span className={`sbadge ${statusLabel[c.status]?.tone ?? 'draft'}`}>{statusLabel[c.status]?.label ?? c.status}</span>
              <span className="small muted"> Last synced {ago(c.last_success_at)}.{c.is_demo ? ' Demo connection.' : ''}</span></li>
          ))}
        </ul>
      </section>

      <div className="wcharts">
        {chart('Steps', steps, <Series name="Steps" unit="steps" dp={0} kind="bar" agg="mean" points={pts(steps, undefined, target)} targetName={target ? 'Step target' : undefined} periodName={period} empty="No steps shared in this period." />,
          target ? `Target ${target.toLocaleString('en-GB')}` : undefined)}
        {chart('Sleep', sleep, <Series name="Sleep" unit="h" dp={1} kind="bar" avg7 points={pts(sleep, (v) => v / 60)} periodName={period} empty="No sleep shared in this period." />)}
        {days(recM)?.size ? chart(METRIC[recM].label, days(recM), <Series name={METRIC[recM].label} unit={METRIC[recM].unit === '%' ? '%' : ''} dp={0} kind="line" avg7 domain={undefined} points={pts(days(recM))} periodName={period} empty="No scores in this period." />,
          'The provider’s own score; not comparable between brands') : null}
        {days(hrvM)?.size ? chart('Heart rate variability', days(hrvM), <Series name={METRIC[hrvM].label} unit="ms" dp={0} kind="line" avg7 points={pts(days(hrvM))} periodName={period} empty="No HRV in this period." />,
          'One device and method only') : null}
        {rhrDays?.size ? chart('Resting heart rate', rhrDays, <Series name="Resting heart rate" unit="bpm" dp={0} kind="line" avg7 points={pts(rhrDays)} periodName={period} empty="No resting heart rate in this period." />) : null}
        {days('workout_duration')?.size || days('day_strain')?.size ? chart('Training workload', days('workout_duration'),
          <Series name="Recorded training" unit="min" dp={0} kind="bar" agg="sum" points={pts(days('workout_duration'))} periodName={period} empty="No workouts recorded by a device in this period." />) : null}
        {chart('Weight', weight, <Series name="Weight" unit={weightUnit(units)} dp={1} kind="line" avg7 headline="trend" points={pts(weight, wf)} periodName={period} empty="No weigh-ins in this period." />)}
        {days('total_energy')?.size || days('active_energy')?.size ? chart(days('total_energy')?.size ? 'Calories burned' : 'Active calories', days('total_energy')?.size ? days('total_energy') : days('active_energy'),
          <Series name="Energy" unit="kcal" dp={0} kind="bar" points={pts(days('total_energy')?.size ? days('total_energy') : days('active_energy'))} periodName={period} empty="No energy readings in this period." />, 'Device estimate') : null}
      </div>

      {hasComp ? (
        <section className="card panel">
          <div className="panelbar"><h2>Sleep stages</h2><span className="small muted">Minutes per night</span></div>
          <div className="wbody">
          <div className="sstack" role="img" aria-label={`Sleep stages per night ${period}`}>
            {comp.map((c) => (
              <div key={c.d} className="scol" title={`${c.d}: ${c.parts.map((p) => `${METRIC[p.k].short} ${p.v ?? '–'} min`).join(', ')}`}>
                {c.parts.map((p) => <i key={p.k} style={{ height: `${((p.v ?? 0) / compMax) * 120}px`, background: p.c }} />)}
              </div>
            ))}
          </div>
          <div className="slegend">{STAGES.map((s) => <span key={s.k} style={{ ['--c' as string]: s.c }}>{METRIC[s.k].short}</span>)}</div>
          {srcNote(days('sleep_deep'))}
          </div>
        </section>
      ) : null}

      <section className="card panel">
        <div className="panelbar"><h2>Compare two measures</h2></div>
        <div className="wbody"><Overlay dates={dates} series={overlay} pairs={PAIRS} /></div>
      </section>

      <section className="card panel">
        <div className="panelbar"><h2>Last full week</h2><span className="small muted">Week of {new Date(weekStart + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })} against the week before</span></div>
        <div className="wbody">
          <WeekFigures figs={figs} />
          <h3 className="small">Draft summary</h3>
          <p className="wdraft">{draft}</p>
          <p className="small muted">A starting point built from the numbers above. Nothing is sent until you write and send a reply.</p>
        </div>
      </section>
    </div>
  )
}
