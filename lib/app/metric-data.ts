import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/lib/domain/dates'
import { fromKg, weightUnit, type Units } from '@/lib/domain/units'
import { loadDaily, dailyPoints } from './client-series'
import { loadPrefs, loadResolved, loadConnections } from '@/lib/wearables/data'
import { parseSeries } from '@/lib/wearables/analytics'
import { PROVIDERS, type MetricKey } from '@/lib/wearables/catalogue'
import type { DayPoint, DetailDef } from './metric-detail'

export const PROVIDER_NAMES: Record<string, string> = Object.fromEntries(PROVIDERS.map((p) => [p.key, p.label]))

// One measure for one client, day by day, with where each value came from. The client's own log wins (it is what
// the coach reviews); a day with no log entry shows the connected device's reading, labelled as such.
// Days with neither stay empty: nothing is estimated or filled in.
export async function loadMetricDetail(supabase: SupabaseClient, ws: string, clientId: string, def: DetailDef, from: string, to: string, units: Units) {
  const [daily, src, prefs] = await Promise.all([
    def.daily ? loadDaily(supabase, clientId, from, to) : Promise.resolve(null),
    def.daily ? supabase.from('metric_observations').select('local_date, source_provider').eq('client_id', clientId).eq('metric_key', def.daily).gte('local_date', from).lte('local_date', to).limit(2000) : Promise.resolve({ data: [] }),
    def.wearable ? loadPrefs(supabase, ws, clientId) : Promise.resolve([]),
  ])
  const dev = def.wearable ? await loadResolved(supabase, ws, clientId, from, to, [def.wearable], prefs).catch(() => null) : null
  const devDays = dev?.r.get(clientId)?.get(def.wearable as MetricKey)
  const srcBy = new Map(((src.data ?? []) as { local_date: string; source_provider: string | null }[]).map((r) => [r.local_date, r.source_provider]))
  const base = daily && def.daily ? dailyPoints(daily, def.daily, from, to, units) : null
  const out: DayPoint[] = []
  let i = 0
  for (let d = from; d <= to; d = addDays(d, 1), i++) {
    const own = base?.[i]
    if (own && own.v !== null) {
      const p = srcBy.get(d) ?? null
      out.push({ d, v: own.v, src: p ? 'confirmed' : 'manual', provider: p, t: own.t ?? null })
      continue
    }
    const day = devDays?.get(d)
    let v = day?.value ?? null
    if (v !== null && def.factor) v = v * def.factor
    if (v !== null && def.key === 'weight') v = fromKg(v, units)
    out.push({ d, v: v === null ? null : Math.round(v * 10 ** def.dp) / 10 ** def.dp, src: v === null ? null : 'device', provider: v === null ? null : day!.provider, t: own?.t ?? null })
  }
  return { points: out, demo: !!dev?.demo, unit: def.key === 'weight' ? weightUnit(units) : def.unit }
}

export type Night = { date: string; provider: string; minutes: number; bed: string | null; wake: string | null; stages: { k: 'deep' | 'light' | 'rem' | 'awake'; label: string; min: number }[]; demo: boolean; tz: string }

// The most recent night a device recorded, with bedtime, wake time and stage totals when the device sent them.
// Stage totals are not a timeline: the integrations send minutes per stage, not the order they came in.
export async function lastNight(supabase: SupabaseClient, ws: string, clientId: string, today: string): Promise<Night | null> {
  const { data } = await supabase.rpc('wearable_series', { ws, client: clientId, from_d: addDays(today, -3), to_d: today, metrics: ['sleep_total', 'sleep_deep', 'sleep_light', 'sleep_rem', 'sleep_awake'] })
  const obs = parseSeries(data).filter((o) => o.value !== null && (o.quality === 'valid' || o.quality === 'calibrating'))
  const main = obs.filter((o) => o.metric === 'sleep_total').sort((a, b) => (a.date === b.date ? b.value! - a.value! : b.date.localeCompare(a.date)))[0]
  if (!main) return null
  const same = obs.filter((o) => o.provider === main.provider && o.date === main.date && o.at === main.at)
  const st = (m: MetricKey) => same.find((o) => o.metric === m)?.value ?? null
  const stages = ([['deep', 'Deep', 'sleep_deep'], ['light', 'Light', 'sleep_light'], ['rem', 'REM', 'sleep_rem'], ['awake', 'Awake', 'sleep_awake']] as const)
    .flatMap(([k, label, m]) => { const min = st(m); return min === null ? [] : [{ k, label: label as string, min }] })
  const conns = await loadConnections(supabase, ws, clientId).catch(() => [])
  const tz = conns.find((c) => c.provider === main.provider)?.time_zone ?? 'Europe/London'
  return { date: main.date, provider: main.provider, minutes: main.value!, bed: main.at || null, wake: main.end, stages, demo: main.demo, tz }
}
