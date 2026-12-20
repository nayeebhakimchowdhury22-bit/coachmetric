import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PROVIDER, METRIC, type MetricKey, type ProviderKey } from './catalogue.ts'
import { coverage, mean, seriesFor, withManual, type Day, type Resolved } from './analytics.ts'
import { evaluate, settingsFrom, visible, type Alert, type RuleSetting } from './alerts.ts'
import { loadConnections, loadManual, loadPrefs, loadResolved, loadStepTargets, type ConnRow } from './data.ts'
import { addDaysIso } from './time.ts'

export type InsightRow = {
  client: string; name: string; providers: ProviderKey[]; demo: boolean
  steps: number | null; stepTarget: number | null; adherence: number | null
  sleepH: number | null; recovery: { value: number; label: string; provider: ProviderKey } | null; restingHr: number | null
  hrvTrend: number | null; hrvProvider: ProviderKey | null; weightChange: number | null; weight: number | null
  lastSync: string | null; syncIssue: boolean; alerts: Alert[]; covered: number; days: number
  spark: (number | null)[]
}

const ATT = ['expired', 'reconnect_required', 'permission_required', 'sync_failed']
const METRICS: MetricKey[] = ['steps', 'sleep_total', 'recovery_score', 'readiness_score', 'resting_hr', 'hrv_rmssd', 'hrv_sdnn', 'weight', 'workout_duration']

function recoveryOf(r: Resolved, c: string): { days?: Map<string, Day>; label: string } {
  const rec = r.get(c)?.get('recovery_score'), red = r.get(c)?.get('readiness_score')
  return (rec?.size ?? 0) >= (red?.size ?? 0) ? { days: rec, label: 'Recovery' } : { days: red, label: 'Readiness' }
}

// Everything the coach dashboard needs, built only from what each client shares (row-level security).
export async function loadInsights(supabase: SupabaseClient, ws: string, today: string, rangeDays: number) {
  const from = addDaysIso(today, -(rangeDays - 1))
  const dataFrom = addDaysIso(today, -(Math.max(rangeDays, 7) + 35)) // room for alert baselines
  const [clientsQ, conns, prefs, targets, rules, states] = await Promise.all([
    supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws).is('archived_at', null).order('display_name').limit(500),
    loadConnections(supabase, ws), loadPrefs(supabase, ws), loadStepTargets(supabase, ws, today),
    supabase.from('wearable_alert_rules').select('rule, enabled, threshold, days').eq('workspace_id', ws),
    supabase.from('wearable_alert_states').select('client_id, fingerprint, status, snoozed_until').eq('workspace_id', ws).limit(2000),
  ])
  const clients = (clientsQ.data ?? []) as { id: string; display_name: string }[]
  const sharing = new Set(prefs.filter((p) => p.share_on).map((p) => p.client_id))
  const visibleClients = clients.filter((c) => sharing.has(c.id))
  const { r, demo } = visibleClients.length ? await loadResolved(supabase, ws, null, dataFrom, today, METRICS, prefs) : { r: new Map() as Resolved, demo: false }
  const manual = visibleClients.length ? await loadManual(supabase, ws, visibleClients.map((c) => c.id), dataFrom, today) : new Map()
  const settings: RuleSetting[] = settingsFrom((rules.data ?? []) as { rule: string; enabled: boolean; threshold: number; days: number }[])

  const rows: InsightRow[] = visibleClients.map((c) => {
    const cc = conns.filter((x) => x.client_id === c.id)
    // Check-in entries the coach already sees fill days no shared device covered.
    const steps = withManual(r, c.id, 'steps', manual.get(c.id)?.steps ?? new Map())
    const sleep = r.get(c.id)?.get('sleep_total')
    const rec = recoveryOf(r, c.id)
    const rhr = r.get(c.id)?.get('resting_hr')
    const hrvR = r.get(c.id)?.get('hrv_rmssd'), hrvS = r.get(c.id)?.get('hrv_sdnn')
    const hrv = (hrvR?.size ?? 0) >= (hrvS?.size ?? 0) ? hrvR : hrvS
    const weight = r.get(c.id)?.get('weight')
    const vals = (d: Map<string, Day> | undefined, a = from, b = today) => seriesFor(d, a, b).map((x) => x.v)
    const target = targets.get(c.id) ?? null
    const stepVals = vals(steps).filter((v): v is number => v !== null)
    const adherence = target && stepVals.length ? Math.round((stepVals.filter((v) => v >= target).length / stepVals.length) * 100) : null
    const hrvNow = mean(vals(hrv, addDaysIso(today, -6), today)), hrvBase = mean(vals(hrv, addDaysIso(today, -34), addDaysIso(today, -7)))
    const wv = vals(weight).filter((v): v is number => v !== null)
    const recNow = mean(vals(rec.days, addDaysIso(today, -6)))
    const recProvider = [...(rec.days?.values() ?? [])].find((x) => x.provider && x.provider !== 'manual')?.provider as ProviderKey | undefined
    const any = [steps, sleep, rec.days, rhr, hrv, weight, r.get(c.id)?.get('workout_duration')]
    const anyReading = any.flatMap((d) => [...(d?.entries() ?? [])].filter(([, x]) => x.value !== null && x.provider !== 'manual').map(([dd]) => dd)).sort().at(-1) ?? null
    const alerts = evaluate({
      client: c.id, name: c.display_name, today, stepTarget: target, steps, sleep, recovery: rec.days, recoveryLabel: rec.label, restingHr: rhr, hrv,
      workouts: r.get(c.id)?.get('workout_duration'), anyReading,
      connections: cc.map((x: ConnRow) => ({ provider: x.provider, label: PROVIDER[x.provider].label, status: x.status, lastSuccess: x.last_success_at, demo: x.is_demo })),
    }, settings)
    const cov = coverage(sleep?.size ? sleep : steps, from, today)
    return {
      client: c.id, name: c.display_name, providers: cc.map((x) => x.provider), demo: cc.some((x) => x.is_demo),
      steps: stepVals.length ? Math.round(mean(stepVals)!) : null, stepTarget: target, adherence,
      sleepH: mean(vals(sleep)) === null ? null : Math.round((mean(vals(sleep))! / 60) * 10) / 10,
      recovery: recNow !== null && recProvider ? { value: Math.round(recNow), label: rec.label, provider: recProvider } : null,
      restingHr: mean(vals(rhr)) === null ? null : Math.round(mean(vals(rhr))!),
      hrvTrend: hrvNow !== null && hrvBase !== null ? Math.round(((hrvNow - hrvBase) / hrvBase) * 100) : null,
      hrvProvider: ([...(hrv?.values() ?? [])].find((x) => x.provider && x.provider !== 'manual')?.provider as ProviderKey) ?? null,
      weightChange: wv.length >= 2 ? Math.round((wv[wv.length - 1]! - wv[0]!) * 10) / 10 : null, weight: wv.length ? wv[wv.length - 1]! : null,
      lastSync: cc.map((x) => x.last_success_at).filter((x): x is string => !!x).sort().at(-1) ?? null,
      syncIssue: cc.some((x) => ATT.includes(x.status)),
      alerts: visible(alerts, (states.data ?? []) as { client_id: string; fingerprint: string; status: 'reviewed' | 'snoozed'; snoozed_until: string | null }[], today),
      covered: cov.have, days: cov.of, spark: vals(steps, addDaysIso(today, -13), today),
    }
  })
  return { rows, demo, settings, hidden: clients.length - visibleClients.length, from }
}

export const metricLabel = (m: MetricKey) => METRIC[m].label
