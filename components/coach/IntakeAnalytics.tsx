import { Series } from '@/components/charts/Series'
import { fmt, intakeSummary, targetOn, NUTRIENTS } from '@/lib/app/nutrition'
import { intakePoints, loadIntake } from '@/lib/app/intake-days'
import '@/app/nutrition.css'

type Loaded = Awaited<ReturnType<typeof loadIntake>>
const pc = (x: { hit: number; of: number }) => `${x.hit} of ${x.of} days`

// Calories and macros over a period against the coach's targets, from meals logged here and MyFitnessPal together.
export function IntakeAnalytics({ data, from, to, periodName, prevFrom }: { data: Loaded; from: string; to: string; periodName: string; prevFrom?: string }) {
  const dates = intakePoints(data, 'kcal', from, to).map((p) => p.k)
  const s = intakeSummary(data.days, data.targets, dates)
  if (!s.days) return <p className="panelempty">No food logged {periodName}. It shows here once they log meals in CoachMetric or add their MyFitnessPal diary.</p>
  const now = (k: (typeof NUTRIENTS)[number]['key']) => targetOn(data.targets, k, to)
  return (
    <>
      <dl className="nkpis">
        {NUTRIENTS.map((n) => (
          <div key={n.key}><dt>{n.label} a day</dt><dd>{s.avg[n.key] === null ? '–' : <>{fmt(s.avg[n.key]!)}<small> {n.unit}</small></>}</dd>
            <dd className="nkpi-s">{now(n.key) ? `Target ${fmt(now(n.key)!)} ${n.unit}` : 'No target set'}</dd></div>
        ))}
        <div><dt>Days logged</dt><dd>{s.days}<small> of {s.of}</small></dd><dd className="nkpi-s">{s.mfp ? `${s.mfp} from MyFitnessPal` : 'All logged here'}</dd></div>
        <div><dt>On target</dt><dd>{s.kcalHit.of ? <>{s.kcalHit.hit}<small> of {s.kcalHit.of}</small></> : '–'}</dd>
          <dd className="nkpi-s">{s.kcalHit.of ? 'Days within 10% of calories' : 'Set a calorie target to see this'}{s.proteinHit.of ? `. Protein reached on ${pc(s.proteinHit)}` : ''}</dd></div>
      </dl>
      {s.split ? (
        <div className="nsplit">
          <p className="small"><strong>Where calories came from</strong> <span className="muted">protein {s.split.protein}%, carbs {s.split.carbs}%, fat {s.split.fat}%</span></p>
          <div className="nsplit-bar" aria-hidden="true"><i className="p" style={{ width: `${s.split.protein}%` }} /><i className="c" style={{ width: `${s.split.carbs}%` }} /><i className="f" style={{ width: `${s.split.fat}%` }} /></div>
        </div>
      ) : null}
      <div className="ncharts">
        {NUTRIENTS.map((n) => {
          const prev = prevFrom ? intakePoints(data, n.key, prevFrom, from).slice(0, dates.length).map((p) => p.v) : []
          return (
            <section key={n.key} aria-label={n.label}>
              <h3>{n.label}</h3>
              <Series name={n.label} unit={n.unit} dp={0} kind="bar" points={intakePoints(data, n.key, from, to)} prev={prev.some((v) => v !== null) ? prev : undefined} periodName={periodName} empty={`No ${n.label.toLowerCase()} logged in this period.`} />
            </section>
          )
        })}
      </div>
    </>
  )
}
