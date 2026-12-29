import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/lib/domain/dates'
import { paged } from './paged'
import { intakeDays, targetOn, type Intake, type NutrientKey, type TargetSpan } from './nutrition'
import type { Pt } from './series'

const COLS = 'local_date, kcal, protein_g, carbs_g, fat_g'
type Row = Parameters<typeof intakeDays>[0][number]

// One client's calories and macros for each day between two dates, with the targets that applied.
export async function loadIntake(supabase: SupabaseClient, clientId: string, from: string, to: string): Promise<{ days: Map<string, Intake>; targets: TargetSpan[] }> {
  const [logged, imported, targets] = await Promise.all([
    paged<Row>((a, b) => supabase.from('meals').select(COLS).eq('client_id', clientId).gte('local_date', from).lte('local_date', to).order('id').range(a, b)),
    paged<Row>((a, b) => supabase.from('nutrition_imports').select(COLS).eq('client_id', clientId).gte('local_date', from).lte('local_date', to).order('local_date').order('meal').range(a, b)),
    supabase.from('nutrition_targets').select('starts_on, ends_on, kcal, protein_g, carbs_g, fat_g').eq('client_id', clientId).lte('starts_on', to).or(`ends_on.is.null,ends_on.gte.${from}`).order('starts_on', { ascending: false }).limit(200),
  ])
  return { days: intakeDays(logged, imported), targets: (targets.data ?? []) as TargetSpan[] }
}

export function intakePoints(x: { days: Map<string, Intake>; targets: TargetSpan[] }, key: NutrientKey, from: string, to: string): Pt[] {
  const out: Pt[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ k: d, v: x.days.get(d)?.[key] ?? null, t: targetOn(x.targets, key, d) })
  return out
}

export type ImportState = { from: string; to: string; at: string }
// What is held from MyFitnessPal for this client: the first and last day, and when it was last added to.
export async function loadImportState(supabase: SupabaseClient, clientId: string): Promise<ImportState | null> {
  const q = () => supabase.from('nutrition_imports').select('local_date, imported_at').eq('client_id', clientId).limit(1)
  const [a, b, c] = await Promise.all([q().order('local_date'), q().order('local_date', { ascending: false }), q().order('imported_at', { ascending: false })])
  return a.data?.[0] && b.data?.[0] && c.data?.[0] ? { from: a.data[0].local_date, to: b.data[0].local_date, at: c.data[0].imported_at } : null
}
