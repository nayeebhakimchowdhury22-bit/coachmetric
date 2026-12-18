import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, weekStart } from '@/lib/domain/dates'

export type MetricWeek = { week_start: string; metric_key: string; days_recorded: number; mean: number | null; min_value: number | null; max_value: number | null; target: number | null; days_on_target: number }
export type TrainingWeek = { week_start: string; planned: number | null; completed: number; rate_pct: number | null }

// Bounded read: at most `weeks` complete-or-current weeks, computed in the database under the caller's access rules.
export async function loadProgress(supabase: SupabaseClient, clientId: string, today: string, weeks: number) {
  const to = weekStart(today)
  const from = addDays(to, -7 * (weeks - 1))
  const [m, t] = await Promise.all([
    supabase.rpc('metric_weekly', { client: clientId, from_week: from, to_week: to }),
    supabase.rpc('training_weekly', { client: clientId, from_week: from, to_week: to }),
  ])
  if (m.error || t.error) throw new Error('load_failed')
  const metrics = (m.data as MetricWeek[]).map((r) => ({ ...r, mean: r.mean === null ? null : Number(r.mean), target: r.target === null ? null : Number(r.target) }))
  return { from, to, metrics, training: t.data as TrainingWeek[] }
}
