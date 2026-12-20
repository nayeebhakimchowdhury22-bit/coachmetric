import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMetric, isProvider, type MetricKey, type ProviderKey } from './catalogue.ts'
import { parseSeries, resolve, type Prefs, type Resolved } from './analytics.ts'

export type ConnRow = {
  id: string; client_id: string; provider: ProviderKey; status: string; device_name: string | null; is_demo: boolean
  connected_at: string | null; last_success_at: string | null; last_attempt_at: string | null; last_error: string | null
  failure_count: number; granted_scopes: string[]; time_zone: string; backfilled_at: string | null; disconnected_at: string | null
}
export type PrefRow = { client_id: string; metric_key: MetricKey; import_on: boolean; share_on: boolean; preferred_provider: ProviderKey | null }

const CONN_COLS = 'id, client_id, provider, status, device_name, is_demo, connected_at, last_success_at, last_attempt_at, last_error, failure_count, granted_scopes, time_zone, backfilled_at, disconnected_at'

// Row-level security decides what comes back: a client gets their own; a coach gets only clients who share.
export async function loadConnections(supabase: SupabaseClient, ws: string, client?: string) {
  let q = supabase.from('wearable_connections').select(CONN_COLS).eq('workspace_id', ws).neq('status', 'disconnected')
  if (client) q = q.eq('client_id', client)
  const { data } = await q.order('created_at')
  return ((data ?? []) as ConnRow[]).filter((c) => isProvider(c.provider))
}

export async function loadPrefs(supabase: SupabaseClient, ws: string, client?: string) {
  let q = supabase.from('wearable_metric_prefs').select('client_id, metric_key, import_on, share_on, preferred_provider').eq('workspace_id', ws)
  if (client) q = q.eq('client_id', client)
  const { data } = await q.limit(5000)
  return ((data ?? []) as PrefRow[]).filter((p) => isMetric(p.metric_key))
}
export function prefsByClient(rows: PrefRow[]): Map<string, Prefs> {
  const m = new Map<string, Prefs>()
  for (const r of rows) { let p = m.get(r.client_id); if (!p) m.set(r.client_id, (p = {})); p[r.metric_key] = r.preferred_provider }
  return m
}

export async function loadResolved(supabase: SupabaseClient, ws: string, client: string | null, from: string, to: string, metrics: MetricKey[] | null, prefs: PrefRow[]):
  Promise<{ r: Resolved; demo: boolean; count: number }> {
  const { data } = await supabase.rpc('wearable_series', { ws, client, from_d: from, to_d: to, metrics })
  const obs = parseSeries(data)
  return { r: resolve(obs, prefsByClient(prefs)), demo: obs.some((o) => o.demo), count: obs.length }
}

// Manual daily check-in entries for the same period (steps, sleep hours, weight), to fill gaps.
export async function loadManual(supabase: SupabaseClient, ws: string, clients: string[] | null, from: string, to: string) {
  let q = supabase.from('metric_observations').select('client_id, metric_key, local_date, value, source').eq('workspace_id', ws)
    .in('metric_key', ['steps', 'sleep_hours', 'weight']).gte('local_date', from).lte('local_date', to)
  if (clients) q = q.in('client_id', clients)
  const { data } = await q.limit(10000)
  const m = new Map<string, Partial<Record<'steps' | 'sleep_hours' | 'weight', Map<string, number>>>>()
  for (const r of (data ?? []) as { client_id: string; metric_key: 'steps' | 'sleep_hours' | 'weight'; local_date: string; value: number }[]) {
    let c = m.get(r.client_id); if (!c) m.set(r.client_id, (c = {}))
    let k = c[r.metric_key]; if (!k) c[r.metric_key] = k = new Map()
    k.set(r.local_date, Number(r.value))
  }
  return m
}

export async function loadStepTargets(supabase: SupabaseClient, ws: string, today: string) {
  const { data } = await supabase.from('client_targets').select('client_id, target').eq('workspace_id', ws).eq('metric_key', 'steps')
    .lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`)
  return new Map(((data ?? []) as { client_id: string; target: number }[]).map((t) => [t.client_id, Number(t.target)]))
}

export const statusLabel: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Finishing setup', tone: 'pending' },
  active: { label: 'Connected', tone: 'reviewed' },
  syncing: { label: 'Synchronising', tone: 'pending' },
  expired: { label: 'Connection expired', tone: 'overdue' },
  reconnect_required: { label: 'Reconnection required', tone: 'overdue' },
  permission_required: { label: 'Permission required', tone: 'skip' },
  sync_failed: { label: 'Synchronisation failed', tone: 'skip' },
  disconnected: { label: 'Disconnected', tone: 'draft' },
}

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return 'never'
  const m = Math.round((now - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}
