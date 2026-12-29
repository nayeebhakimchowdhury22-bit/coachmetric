import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/lib/domain/dates'
import { fromKg, weightUnit, type Units } from '@/lib/domain/units'
import { dayStrip, type StripDay } from './daily-strip'
import { loadMealDays } from './meal-plan-data'
import { mealDay } from './meal-plan'
import type { MetricRow } from '@/app/c/[ws]/MetricDay'

export type { StripDay } from './daily-strip'

// The daily check-in: the client's measurements for one date (weight, steps, sleep, energy, hunger, whichever
// are switched on) and the last seven days as a strip, so a phone can jump to a missed day.
// Entries stay editable for 30 days, as before. Nothing here opens a review: the coach sees daily entries
// inside the weekly check-in review (Day by day), never as separate tasks.
export async function loadDailyCheckin(supabase: SupabaseClient, ws: string, clientId: string, units: Units, today: string, date: string, nutrition: boolean) {
  const from = addDays(today, -6)
  const dates = [...new Set([...Array.from({ length: 7 }, (_, i) => addDays(from, i)), date])]
  const [defs, settings, obs, targets, week, meals] = await Promise.all([
    supabase.from('metric_definitions').select('key, label, unit, min_value, max_value, step').order('key'),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', clientId),
    supabase.from('metric_observations').select('metric_key, value, version, source_provider').eq('client_id', clientId).eq('local_date', date),
    supabase.from('client_targets').select('metric_key, target').eq('client_id', clientId).lte('starts_on', date).or(`ends_on.is.null,ends_on.gte.${date}`),
    supabase.from('metric_observations').select('local_date, metric_key').eq('client_id', clientId).gte('local_date', from).lte('local_date', today).limit(500),
    // With nutrition switched off there is no question about meals.
    nutrition ? loadMealDays(supabase, ws, clientId, dates) : dates.map((d) => mealDay(d, [], [], { trained: new Set(), planned: new Set(), usesCalendar: false })),
  ])
  if (defs.error || settings.error || obs.error) throw new Error('load_failed')

  const off = new Set((settings.data ?? []).filter((s) => !s.enabled).map((s) => s.metric_key))
  const weightOn = !!settings.data?.find((s) => s.metric_key === 'weight' && s.enabled)
  const order = ['weight', 'steps', 'sleep_hours', 'energy', 'hunger']
  const rows: MetricRow[] = (defs.data ?? [])
    .filter((d) => !off.has(d.key))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    .map((d) => {
      const o = obs.data?.find((x) => x.metric_key === d.key)
      const t = targets.data?.find((x) => x.metric_key === d.key)
      const isW = d.key === 'weight'
      const conv = (v: number) => (isW ? fromKg(v, units) : v)
      return {
        key: d.key, label: d.label, unit: isW ? weightUnit(units) : d.unit === '1–5' || d.unit === 'steps' ? '' : d.unit ?? '',
        min: conv(Number(d.min_value)), max: conv(Number(d.max_value)), step: Number(d.step),
        value: o ? conv(Number(o.value)) : null, version: o?.version ?? null, target: t ? Number(t.target) : null,
        source: (o as { source_provider?: string | null } | undefined)?.source_provider ?? null,
      }
    })
  const keys = new Set(rows.map((r) => r.key))
  const strip: StripDay[] = dayStrip(today, (week.data ?? []).filter((r) => keys.has(r.metric_key)), rows.length, meals)
  return { rows, strip, weightOn, meals: meals.find((m) => m.date === date)! }
}
