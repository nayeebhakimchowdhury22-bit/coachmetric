import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, localDate, weekStart } from '@/lib/domain/dates'
import { directoryRows, type DirRow } from './directory'

export type ProfileClient = { id: string; display_name: string; archived_at: string | null; created_at: string; checkin_day: number }

// One client's directory row (status, reasons, check-in rhythm, programme), from queries scoped to that
// client, so the profile header agrees with the Clients list and Today without loading the roster.
export async function loadClientRow(supabase: SupabaseClient, ws: string, client: ProfileClient, today: string, tz: string): Promise<DirRow> {
  const id = client.id
  const thisWeek = weekStart(today)
  const lastWeek = addDays(thisWeek, -7)
  const from = addDays(lastWeek, -21)
  const [phase, assign, waiting, skips, sent, approved, intake, late, lastObs, lastWorkout, recent, lastCk] = await Promise.all([
    supabase.from('client_phases').select('goal').eq('client_id', id).is('ends_on', null).maybeSingle(),
    supabase.from('programme_assignments').select('starts_on, programme_versions(programmes(id, name))').eq('client_id', id).is('ends_on', null).maybeSingle(),
    supabase.from('weekly_checkins').select('id, submitted_at, checkin_reviews!left(checkin_id), review_drafts(checkin_id)').eq('client_id', id).is('checkin_reviews', null).order('submitted_at'),
    supabase.from('checkin_skip_requests').select('id').eq('client_id', id).eq('status', 'pending').limit(1),
    supabase.from('weekly_checkins').select('week_start').eq('client_id', id).gte('week_start', from).lte('week_start', thisWeek),
    supabase.from('checkin_skip_requests').select('week_start').eq('client_id', id).eq('status', 'approved').gte('week_start', from).lte('week_start', thisWeek),
    supabase.from('intake_submissions').select('client_id').eq('client_id', id).maybeSingle(),
    supabase.from('client_actions').select('id', { count: 'exact', head: true }).eq('client_id', id).is('completed_at', null).lt('due_on', today),
    supabase.from('metric_observations').select('local_date').eq('client_id', id).order('local_date', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('workout_logs').select('local_date').eq('client_id', id).order('local_date', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('metric_observations').select('local_date').eq('client_id', id).gte('local_date', addDays(today, -6)).lte('local_date', today).limit(100),
    supabase.from('weekly_checkins').select('week_start').eq('client_id', id).order('week_start', { ascending: false }).limit(1).maybeSingle(),
  ])
  const pv = (assign.data?.programme_versions as unknown as { programmes: { id: string; name: string } | null } | null)?.programmes ?? null
  type W = { id: string; submitted_at: string; review_drafts: { checkin_id: string }[] | { checkin_id: string } | null }
  const wait = (waiting.data ?? []) as unknown as W[]
  const [row] = directoryRows({
    now: new Date(), today, lastWeek,
    clients: [{ id, name: client.display_name, archived: !!client.archived_at, joined: localDate(new Date(client.created_at), tz), goal: phase.data?.goal ?? 'none',
      lastEntry: lastObs.data?.local_date ?? null, lastWorkout: lastWorkout.data?.local_date ?? null,
      daysLogged7: new Set((recent.data ?? []).map((r) => r.local_date)).size, lastCheckinWeek: lastCk.data?.week_start ?? null, checkinDay: client.checkin_day }],
    programmes: pv ? new Map([[id, { id: pv.id, name: pv.name, starts: assign.data!.starts_on }]]) : new Map(),
    waiting: wait.map((w) => ({ checkin_id: w.id, client_id: id, submitted_at: w.submitted_at })),
    drafts: new Set(wait.filter((w) => (Array.isArray(w.review_drafts) ? w.review_drafts.length : !!w.review_drafts)).map((w) => w.id)),
    skips: skips.data?.length ? new Set([id]) : new Set(),
    overdueActions: late.count ? new Map([[id, late.count]]) : new Map(),
    sent: (sent.data ?? []).map((r) => ({ client_id: id, week_start: r.week_start })),
    approvedSkips: (approved.data ?? []).map((r) => ({ client_id: id, week_start: r.week_start })),
    intakeDone: intake.data ? new Set([id]) : new Set(),
  })
  return row!
}
