import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fromKg, weightUnit, type Units } from '@/lib/domain/units'
import { PROVIDER, METRIC, type MetricKey, type ProviderKey } from './catalogue.ts'
import { loadConnections, loadPrefs, loadResolved } from './data.ts'

// What the daily check-in can take from connected devices for one date. Values are offered, never saved
// until the client confirms (confirm_wearable_values), and a value the client typed is never replaced
// unless they choose to.
export type AutoItem = {
  checkin: 'steps' | 'sleep_hours' | 'weight'; label: string; unit: string; dp: number
  device: number | null; provider: ProviderKey | null; observation: string | null
  entered: number | null; enteredSource: string | null
  state: 'confirmed' | 'ready' | 'differs' | 'missing' | 'not_supported'
}
export type Autofill = { items: AutoItem[]; lastSync: string | null; providers: ProviderKey[]; demo: boolean; total: number }

const MAP: { checkin: AutoItem['checkin']; metric: MetricKey }[] = [
  { checkin: 'steps', metric: 'steps' }, { checkin: 'sleep_hours', metric: 'sleep_total' }, { checkin: 'weight', metric: 'weight' },
]

export async function loadAutofill(supabase: SupabaseClient, ws: string, clientId: string, date: string, units: Units,
  rows: { key: string; value: number | null; source?: string | null }[]): Promise<Autofill | null> {
  const conns = (await loadConnections(supabase, ws, clientId)).filter((c) => c.status !== 'pending')
  if (!conns.length) return null
  const prefs = await loadPrefs(supabase, ws, clientId)
  const { r, demo } = await loadResolved(supabase, ws, clientId, date, date, MAP.map((m) => m.metric), prefs)
  const live = new Set(conns.map((c) => c.provider))
  const items: AutoItem[] = []
  for (const m of MAP) {
    const row = rows.find((x) => x.key === m.checkin)
    if (!row) continue // switched off in the client's check-in
    const imported = prefs.some((p) => p.metric_key === m.metric && p.import_on) && [...live].some((p) => PROVIDER[p].metrics.includes(m.metric))
    const d = r.get(clientId)?.get(m.metric)?.get(date)
    const isW = m.checkin === 'weight'
    let device: number | null = null
    if (d?.value !== null && d?.value !== undefined && d.provider !== 'manual') {
      const raw = m.checkin === 'sleep_hours' ? Math.round((d.value / 60) * 10) / 10 : m.checkin === 'steps' ? Math.round(d.value) : Math.round(d.value * 10) / 10
      device = isW ? Math.round(fromKg(raw, units) * 10) / 10 : raw
    }
    const entered = row.value
    const state: AutoItem['state'] = !imported ? 'not_supported' : device === null ? 'missing'
      : entered === null ? 'ready' : row.source && Math.abs(entered - device) < 0.051 ? 'confirmed' : Math.abs(entered - device) < 0.051 ? 'confirmed' : 'differs'
    items.push({ checkin: m.checkin, label: METRIC[m.metric].label, unit: isW ? weightUnit(units) : m.checkin === 'sleep_hours' ? 'h' : 'steps', dp: m.checkin === 'steps' ? 0 : 1,
      device, provider: d && d.provider !== 'manual' ? d.provider : null, observation: d?.id ?? null, entered, enteredSource: row.source ?? null, state })
  }
  const lastSync = conns.map((c) => c.last_success_at).filter((x): x is string => !!x).sort().at(-1) ?? null
  return { items: items.filter((i) => i.state !== 'not_supported'), lastSync, providers: [...live], demo, total: rows.length }
}
