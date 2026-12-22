import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, localDate, weekStart } from '@/lib/domain/dates'
import { allClients, allRows } from './client-data'
import { directoryRows, type DirRow } from './directory'

type Assignment = { client_id: string; starts_on: string; programme_versions: { programmes: { id: string; name: string } | null } | null }

// Everything the client directory needs, for every client in the workspace (archived included), in a
// fixed number of queries whatever the roster size. Rows are paged 1,000 at a time.
export async function loadDirectory(supabase: SupabaseClient, ws: string, today: string, tz: string): Promise<{ rows: DirRow[]; programmes: { id: string; name: string }[] }> {
  const now = new Date()
  const thisWeek = weekStart(today)
  const lastWeek = addDays(thisWeek, -7)
  const from = addDays(lastWeek, -21)
  const [list, profiles, phases, assigns, queue, drafts, skips, sent, approved, intakes, late, progs] = await Promise.all([
    allClients(supabase, ws, true),
    allRows<{ id: string; created_at: string; checkin_day: number }>((a, b) => supabase.from('client_profiles').select('id, created_at, checkin_day').eq('workspace_id', ws).order('id').range(a, b)),
    allRows<{ client_id: string; goal: string }>((a, b) => supabase.from('client_phases').select('client_id, goal').eq('workspace_id', ws).is('ends_on', null).order('id').range(a, b)),
    allRows<Assignment>((a, b) => supabase.from('programme_assignments').select('client_id, starts_on, programme_versions(programmes(id, name))')
      .eq('workspace_id', ws).is('ends_on', null).order('id').range(a, b) as unknown as PromiseLike<{ data: Assignment[] | null; error: unknown }>),
    // Every check-in still without a reply (review_queue stops at 50, which a big roster can pass).
    allRows<DirRowWaiting>((a, b) => supabase.from('weekly_checkins').select('checkin_id:id, client_id, submitted_at, checkin_reviews!left(checkin_id)')
      .eq('workspace_id', ws).is('checkin_reviews', null).order('id').range(a, b) as unknown as PromiseLike<{ data: DirRowWaiting[] | null; error: unknown }>),
    allRows<{ checkin_id: string }>((a, b) => supabase.from('review_drafts').select('checkin_id').eq('workspace_id', ws).order('checkin_id').range(a, b)),
    allRows<{ client_id: string }>((a, b) => supabase.from('checkin_skip_requests').select('client_id').eq('workspace_id', ws).eq('status', 'pending').order('id').range(a, b)),
    allRows<{ client_id: string; week_start: string }>((a, b) => supabase.from('weekly_checkins').select('client_id, week_start').eq('workspace_id', ws).gte('week_start', from).lte('week_start', thisWeek).order('id').range(a, b)),
    allRows<{ client_id: string; week_start: string }>((a, b) => supabase.from('checkin_skip_requests').select('client_id, week_start').eq('workspace_id', ws).eq('status', 'approved').gte('week_start', from).lte('week_start', thisWeek).order('id').range(a, b)),
    allRows<{ client_id: string }>((a, b) => supabase.from('intake_submissions').select('client_id').eq('workspace_id', ws).order('client_id').range(a, b)),
    allRows<{ client_id: string }>((a, b) => supabase.from('client_actions').select('client_id').eq('workspace_id', ws).is('completed_at', null).lt('due_on', today).order('id').range(a, b)),
    supabase.from('programmes').select('id, name').eq('workspace_id', ws).is('archived_at', null).order('name').limit(300),
  ])
  const prof = new Map(profiles.map((p) => [p.id, p]))
  const aim = new Map(phases.map((p) => [p.client_id, p.goal]))
  const programmes = new Map<string, { id: string; name: string; starts: string }>()
  for (const a of assigns) {
    const p = a.programme_versions?.programmes
    if (p) programmes.set(a.client_id, { id: p.id, name: p.name, starts: a.starts_on })
  }
  const lateBy = new Map<string, number>()
  for (const a of late) lateBy.set(a.client_id, (lateBy.get(a.client_id) ?? 0) + 1)
  const rows = directoryRows({
    now, today, lastWeek,
    clients: list.map((c) => {
      const p = prof.get(c.client_id)
      return { id: c.client_id, name: c.display_name, archived: !!c.archived_at, joined: p ? localDate(new Date(p.created_at), tz) : today, goal: aim.get(c.client_id) ?? 'none',
        lastEntry: c.last_entry, lastWorkout: c.last_workout, daysLogged7: c.days_logged_7, lastCheckinWeek: c.last_checkin_week, checkinDay: p?.checkin_day }
    }),
    programmes, waiting: queue, drafts: new Set(drafts.map((d) => d.checkin_id)), skips: new Set(skips.map((s) => s.client_id)),
    overdueActions: lateBy, sent, approvedSkips: approved, intakeDone: new Set(intakes.map((r) => r.client_id)),
  })
  // Programmes in use, plus any others the coach has, for the filter.
  const used = new Map([...programmes.values()].map((p) => [p.id, p.name]))
  for (const p of progs.data ?? []) used.set(p.id, p.name)
  return { rows, programmes: [...used].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'en-GB')) }
}
type DirRowWaiting = { checkin_id: string; client_id: string; submitted_at: string }
