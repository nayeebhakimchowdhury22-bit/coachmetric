import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/lib/domain/dates'
import { fromKg, type Units } from '@/lib/domain/units'
import type { Pt } from './series'
import { scanById } from './client-data'

export type Daily = { obs: Map<string, Map<string, number>>; targets: { metric_key: string; target: number; starts_on: string; ends_on: string | null }[]
  phases: { name: string; goal: string; starts_on: string; ends_on: string | null; planned_rate_pct: number | null; baseline_kg: number | null }[]; weightOn: boolean }

// One client's daily entries between two dates, with their target and phase history.
export async function loadDaily(supabase: SupabaseClient, id: string, from: string, to: string): Promise<Daily> {
  const [rows, targets, phases, settings] = await Promise.all([
    scanById<{ id: string; metric_key: string; local_date: string; value: number }>((after) => {
      let q = supabase.from('metric_observations').select('id, metric_key, local_date, value').eq('client_id', id).gte('local_date', from).lte('local_date', to)
      if (after) q = q.gt('id', after)
      return q.order('id').limit(1000)
    }),
    supabase.from('client_targets').select('metric_key, target, starts_on, ends_on').eq('client_id', id).limit(200),
    supabase.from('client_phases').select('name, goal, starts_on, ends_on, planned_rate_pct, baseline_kg').eq('client_id', id).limit(50),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', id),
  ])
  const obs = new Map<string, Map<string, number>>()
  for (const r of rows) {
    if (!obs.has(r.metric_key)) obs.set(r.metric_key, new Map())
    obs.get(r.metric_key)!.set(r.local_date, Number(r.value))
  }
  return {
    obs,
    targets: (targets.data ?? []).map((t) => ({ ...t, target: Number(t.target) })),
    phases: (phases.data ?? []).map((p) => ({ ...p, planned_rate_pct: p.planned_rate_pct === null ? null : Number(p.planned_rate_pct), baseline_kg: p.baseline_kg === null ? null : Number(p.baseline_kg) })),
    weightOn: !!settings.data?.find((s) => s.metric_key === 'weight' && s.enabled),
  }
}

// Daily points for one metric from `from` to `to`; days before `joined` and days with nothing are null.
// The dashed line is the target in force that day, or for weight the current phase's planned path:
// the starting weight changed by the planned weekly rate, compounded (maintain: flat).
export function dailyPoints(d: Daily, key: string, from: string, to: string, units: Units): Pt[] {
  const m = d.obs.get(key) ?? new Map<string, number>()
  const out: Pt[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const raw = m.get(day)
    const v = raw === undefined ? null : key === 'weight' ? fromKg(raw, units) : raw
    let t: number | null = null
    if (key === 'weight') {
      const ph = d.phases.find((p) => p.baseline_kg !== null && p.starts_on <= day && (!p.ends_on || p.ends_on >= day))
      if (ph) {
        const sign = ph.goal === 'lose' ? -1 : ph.goal === 'gain' ? 1 : 0
        const weeks = (Date.parse(day) - Date.parse(ph.starts_on)) / (7 * 86400000)
        const kg = ph.baseline_kg! * (1 + (sign * (ph.planned_rate_pct ?? 0)) / 100) ** weeks
        t = Math.round(fromKg(kg, units) * 10) / 10
      }
    } else {
      const tg = d.targets.find((x) => x.metric_key === key && x.starts_on <= day && (!x.ends_on || x.ends_on >= day))
      t = tg ? tg.target : null
    }
    out.push({ k: day, v, t })
  }
  return out
}
