import type { MetricWeek, TrainingWeek } from '@/lib/app/progress'
import { formatMetric, type Units } from '@/lib/domain/units'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const NAMES: Record<string, string> = { weight: 'Body weight', steps: 'Steps', sleep_hours: 'Sleep', energy: 'Energy (1–5)', hunger: 'Hunger (1–5)' }
const ORDER = ['steps', 'sleep_hours', 'energy', 'hunger', 'weight']

// Weekly summaries. Averages use only the days that were recorded, and the number of
// recorded days is always shown next to them, so a missing day never looks like a zero.
// Body weight is shown as a plain weekly average with no colours or judgement.
export function ProgressTables({ metrics, training, units, today, showWeight }: {
  metrics: MetricWeek[]; training: TrainingWeek[]; units: Units; today: string; showWeight: boolean
}) {
  const weeks = [...new Set(metrics.map((m) => m.week_start))].sort().reverse()
  const keys = ORDER.filter((k) => (k !== 'weight' || showWeight) && metrics.some((m) => m.metric_key === k && m.days_recorded > 0))
  const tw = (w: string) => training.find((t) => t.week_start === w)
  const hasTraining = training.some((t) => t.planned !== null || t.completed > 0)

  return (
    <>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Weekly averages</h2>
        {!keys.length ? <p className="empty">Nothing recorded in this period yet.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th scope="col">Week of</th>{keys.map((k) => <th scope="col" className="num" key={k}>{NAMES[k]}</th>)}</tr></thead>
              <tbody>
                {weeks.map((w) => (
                  <tr key={w}>
                    <th scope="row">{label(w)}{w === weeks[0] && w <= today ? <span className="small muted"> (so far)</span> : null}</th>
                    {keys.map((k) => {
                      const r = metrics.find((m) => m.week_start === w && m.metric_key === k)
                      return (
                        <td className="num" key={k}>
                          {formatMetric(k, r?.mean ?? null, units)}
                          <span className="small muted" style={{ display: 'block' }}>
                            {r?.days_recorded ?? 0}/7 days{r?.target ? ` · target met ${r.days_on_target}` : ''}
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted">Averages use only the days with an entry. "Target met" counts days at or above the target set for that day.</p>
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Training</h2>
        {!hasTraining ? <p className="empty">No programme or workouts in this period yet.</p> : (
          <table>
            <thead><tr><th scope="col">Week of</th><th scope="col" className="num">Sessions</th><th scope="col" style={{ width: '40%' }}>Completed</th></tr></thead>
            <tbody>
              {[...training].reverse().map((t) => (
                <tr key={t.week_start}>
                  <th scope="row">{label(t.week_start)}</th>
                  <td className="num">{t.planned === null ? t.completed : `${t.completed} of ${t.planned}`}</td>
                  <td>{t.rate_pct === null ? <span className="small muted">{t.planned === null && t.week_start <= today ? 'No full week planned' : ''}</span>
                    : <div className="bar" role="img" aria-label={`${t.rate_pct}%`}><i style={{ width: `${t.rate_pct}%` }} /></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="small muted">A week counts when a programme was set for the whole week, Monday to Sunday. Each session counts once.</p>
      </section>
    </>
  )
}
