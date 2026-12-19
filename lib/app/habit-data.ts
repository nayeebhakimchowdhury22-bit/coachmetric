import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, weekStart } from '@/lib/domain/dates'
import { week, type Rule, type Tier } from '@/lib/app/habits'

export type HabitCard = {
  id: string; habit: string; name: string; tier: Tier; cue: string | null; rule: Rule; linked: string | null
  starts_on: string; ends_on: string | null; paused: boolean; locked: boolean
  successes: number; opportunities: number; met: boolean; todayValue: number | null
  week: ReturnType<typeof week>
}

// Assignments active on `day` (or still to start), their 30-day evidence from the database and the week view.
export async function loadHabits(supabase: SupabaseClient, clientId: string, today: string, day = today): Promise<HabitCard[]> {
  const from = addDays(weekStart(day), -1)
  const [as, prog] = await Promise.all([
    supabase.from('habit_assignments').select('id, habit_id, starts_on, ends_on, rule_min, rule_max, per_week, habits(name, kind, unit, rule_min, rule_max, per_week, tier, cue, metric_key), habit_pauses(starts_on, ends_on)')
      .eq('client_id', clientId).or(`ends_on.is.null,ends_on.gte.${weekStart(day)}`).lte('starts_on', addDays(weekStart(day), 6)).order('starts_on').limit(50),
    supabase.rpc('habit_progress', { client: clientId }),
  ])
  const list = as.data ?? []
  if (!list.length) return []
  const ids = list.map((a) => a.id)
  const [ent, steps] = await Promise.all([
    supabase.from('habit_entries').select('assignment_id, local_date, value').in('assignment_id', ids).gte('local_date', from).limit(1000),
    supabase.from('metric_observations').select('metric_key, local_date, value').eq('client_id', clientId).in('metric_key', ['steps', 'sleep_hours']).gte('local_date', from).limit(200),
  ])
  const progress = (prog.data ?? []) as { assignment_id: string; successes: number; opportunities: number; met: boolean; unlocked: boolean }[]
  return list.map((a) => {
    const h = a.habits as unknown as { name: string; kind: Rule['kind']; unit: string | null; rule_min: number | null; rule_max: number | null; per_week: number | null; tier: Tier; cue: string | null; metric_key: string | null }
    const n = (x: number | null) => (x === null ? null : Number(x))
    const rule: Rule = { kind: h.kind, lo: n(a.rule_min ?? h.rule_min), hi: n(a.rule_max ?? h.rule_max), per_week: a.per_week ?? h.per_week, unit: h.unit }
    const entries = h.metric_key
      ? (steps.data ?? []).filter((o) => o.metric_key === h.metric_key).map((o) => ({ local_date: o.local_date as string, value: Number(o.value) }))
      : (ent.data ?? []).filter((e) => e.assignment_id === a.id).map((e) => ({ local_date: e.local_date as string, value: Number(e.value) }))
    const pauses = (a.habit_pauses ?? []) as { starts_on: string; ends_on: string | null }[]
    const p = progress.find((x) => x.assignment_id === a.id)
    const locked = a.starts_on <= today ? !(p?.unlocked ?? false) : false
    return {
      id: a.id, habit: a.habit_id, name: h.name, tier: h.tier, cue: h.cue, rule, linked: h.metric_key, starts_on: a.starts_on, ends_on: a.ends_on,
      paused: pauses.some((x) => today >= x.starts_on && (x.ends_on === null || today <= x.ends_on)), locked,
      successes: p?.successes ?? 0, opportunities: p?.opportunities ?? 0, met: p?.met ?? false,
      todayValue: entries.find((e) => e.local_date === today)?.value ?? null,
      week: week(day, today, { starts_on: a.starts_on, ends_on: a.ends_on, locked }, rule, entries, pauses),
    }
  })
}

// Why Growth and Mastery are still locked: the Foundation habit furthest from 75%.
export function limiting(cards: HabitCard[], today: string): HabitCard | null {
  const below = cards.filter((c) => c.tier === 'foundation' && !c.met && c.starts_on <= today)
  return below.sort((a, b) => (a.opportunities ? a.successes / a.opportunities : 0) - (b.opportunities ? b.successes / b.opportunities : 0))[0] ?? null
}

// One sentence for a locked habit, naming the limiting Foundation habit and its counts.
export function lockedText(cards: HabitCard[], today: string, forCoach = false): string {
  const l = limiting(cards, today)
  const opens = forCoach ? 'Opens for this client when' : 'Opens when'
  if (!l) return forCoach ? 'Opens once a Foundation habit has started and reaches 75% over the last 30 days.' : 'Opens once you have a Foundation habit at 75% or better over the last 30 days.'
  return l.opportunities
    ? `${opens} ${l.name} reaches 75% over the last 30 days (now ${l.successes} of ${l.opportunities}).`
    : `${opens} ${l.name} reaches 75% over the last 30 days. It starts counting tomorrow.`
}
