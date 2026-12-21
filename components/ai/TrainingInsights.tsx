import '@/app/ai.css'
import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadBundle, bundleRange, type AiSettings } from '@/lib/ai/server'
import { plateaus, hrefsFor, range } from '@/lib/ai/rules'
import { programmeReview } from '@/lib/ai/compose'

// D (plateau) and E (programme review) on the client's Training tab. Read-only: every suggestion links to the
// place where the coach would make the change; nothing here edits a programme.
export async function TrainingInsights({ supabase, ws, clientId, today, settings }: { supabase: SupabaseClient; ws: string; clientId: string; today: string; settings: AiSettings }) {
  const r = bundleRange(today)
  let b
  try { b = await loadBundle(supabase, clientId, r.from, r.to) } catch {
    return <section className="card panel"><div className="panelbar"><h2>Programme review</h2></div><p className="panelempty">We couldn’t load the training records. Reload the page to try again.</p></section>
  }
  const pl = plateaus(b, settings)
  const sugg = programmeReview(b, settings, hrefsFor(ws, clientId), { plateaus: pl })
  const based = `Based on logged workouts and planned sessions, ${range(r.from, r.to)}. Fixed rules, version ${settings.rule_version}.`
  const shown = pl.filter((p) => p.status !== 'insufficient' || p.exposures.length >= 2).slice(0, 8)
  return (
    <>
      <section className="card panel" id="ai-review">
        <div className="panelbar"><h2>Programme review</h2><span className="small muted">Suggestions only</span></div>
        {sugg.length ? (
          <ol className="aisugg">{sugg.map((s) => (
            <li key={s.id}>
              <dl>
                <dt>Observed</dt><dd>{s.observed}</dd>
                <dt>Check</dt><dd>{s.check}</dd>
                <dt>Consider</dt><dd>{s.consider}</dd>
                <dt>Assess</dt><dd>{s.assess}</dd>
              </dl>
              <span><Link className="btn small secondary" href={s.href}>{s.hrefLabel}</Link></span>
            </li>
          ))}</ol>
        ) : <p className="panelempty">Nothing to suggest from the last 16 weeks of records.</p>}
        <p className="aimeta small muted">{based} Nothing is changed until you edit the programme yourself.</p>
      </section>
      <section className="card panel" id="ai-plateau">
        <div className="panelbar"><h2>Strength trend</h2><span className="small muted">Same exercise, same rep range</span></div>
        {shown.length ? (
          <ul className="aiplateau">{shown.map((p) => (
            <li key={`${p.exercise}${p.repRange}`}>
              <span><strong>{p.name}</strong> <span className="muted">· {p.repRange} reps</span>{' '}
                <span className={`sbadge ${p.status === 'plateau' ? 'attn' : p.status === 'progressing' ? 'reviewed' : ''}`}>
                  {p.status === 'plateau' ? 'Possible plateau' : p.status === 'progressing' ? 'Progressing' : p.status === 'maintenance' ? 'Planned maintenance' : 'Not enough data'}</span></span>
              <span className="small muted">{p.status === 'progressing' && p.early && p.late
                ? `${p.reason} ${p.early.kg} kg × ${p.early.reps} to ${p.late.kg} kg × ${p.late.reps} over ${p.exposures.length} sessions.`
                : p.reason}</span>
            </li>
          ))}</ul>
        ) : <p className="panelempty">Insufficient comparable data: no exercise has been logged against its programme more than once.</p>}
        <p className="aimeta small muted">A flat trend is not a sign of overtraining or injury; it means the best working set has not moved. Warm-ups, substitutes and deload weeks are left out.</p>
      </section>
    </>
  )
}
