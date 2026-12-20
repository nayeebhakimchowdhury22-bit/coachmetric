import 'server-only'
import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { weekDraft, weekFigures } from '@/lib/wearables/analytics'
import { loadManual, loadPrefs, loadResolved } from '@/lib/wearables/data'
import { addDaysIso } from '@/lib/wearables/time'
import { WeekFigures } from './WeekFigures'

// The check-in week as the client's devices recorded it, beside what they wrote. Built only from measures
// the client shares with the coach (row-level security). Advisory: a draft the coach can copy, never sent.
export async function DeviceWeek({ supabase, ws, client, name, weekStart, stepTarget }: { supabase: SupabaseClient; ws: string; client: string; name: string; weekStart: string; stepTarget: number | null }) {
  const from = addDaysIso(weekStart, -7), to = addDaysIso(weekStart, 6)
  const prefs = await loadPrefs(supabase, ws, client)
  const [{ r, demo, count }, manual] = await Promise.all([loadResolved(supabase, ws, client, from, to, null, prefs), loadManual(supabase, ws, [client], from, to)])
  if (!count) return null
  const figs = weekFigures({ r, client, weekStart, stepTarget, manual: manual.get(client) ?? {} })
  return (
    <section className="card panel" aria-labelledby="devices-h">
      <header className="panelbar"><h2 id="devices-h">From their devices</h2>
        <Link className="small" href={`/coach/${ws}/clients/${client}?tab=wearables`}>Wearable analytics</Link></header>
      <div className="wbody">
        {demo ? <p className="small"><span className="demotag">Demo data</span></p> : null}
        <WeekFigures figs={figs} />
        <h3 className="small">Draft summary</h3>
        <p className="wdraft">{weekDraft(name, figs)}</p>
        <p className="small muted">Built from the shared readings above. Copy what helps into your feedback; nothing is sent from here.</p>
      </div>
    </section>
  )
}
