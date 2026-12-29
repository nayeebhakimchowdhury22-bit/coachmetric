import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AlertItem } from '@/components/AlertList'
import type { AlertRow } from './alerts'

const COLS = 'id, kind, created_at, read_at, client_id, subject_id'

// The caller's own alerts (row-level security), up to 100 unread newest first and the 30 latest read,
// with the client names and check-in weeks the text needs.
export async function loadAlerts(supabase: SupabaseClient, ws: string, coach: boolean) {
  const [unread, read, mutes] = await Promise.all([
    supabase.from('notifications').select(COLS).eq('workspace_id', ws).is('read_at', null).order('created_at', { ascending: false }).order('id').limit(101),
    supabase.from('notifications').select(COLS).eq('workspace_id', ws).not('read_at', 'is', null).order('created_at', { ascending: false }).limit(30),
    supabase.from('notification_mutes').select('kind'),
  ])
  if (unread.error || read.error) throw new Error('load_failed')
  const more = (unread.data?.length ?? 0) > 100
  const rows = [...(unread.data ?? []).slice(0, 100), ...(read.data ?? [])] as AlertRow[]
  const items = await withNames(supabase, rows, coach)
  return { items, more, muted: (mutes.data ?? []).map((m) => m.kind as string) }
}

export async function unreadAlerts(supabase: SupabaseClient, ws: string) {
  const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('read_at', null)
  return count ?? 0
}

// Adds the client names and check-in weeks that alert text needs.
async function withNames(supabase: SupabaseClient, rows: AlertRow[], coach: boolean): Promise<AlertItem[]> {
  const clientIds = [...new Set(rows.map((r) => r.client_id).filter((x): x is string => !!x))]
  const checkinIds = [...new Set(rows.filter((r) => r.kind === 'checkin_submitted' || r.kind === 'feedback_sent').map((r) => r.subject_id).filter((x): x is string => !!x))]
  const skipIds = [...new Set(rows.filter((r) => r.kind === 'skip_requested').map((r) => r.subject_id).filter((x): x is string => !!x))]
  const boardIds = [...new Set(rows.filter((r) => r.kind === 'board_posted').map((r) => r.subject_id).filter((x): x is string => !!x))]
  const formIds = [...new Set(rows.filter((r) => r.kind === 'form_sent' || r.kind === 'form_answered').map((r) => r.subject_id).filter((x): x is string => !!x))]
  // Board titles come through row-level security: an item the reader can no longer see gives no title.
  const [names, weeks, skips, board, forms] = await Promise.all([
    coach && clientIds.length ? supabase.from('client_profiles').select('id, display_name').in('id', clientIds) : Promise.resolve({ data: [] as { id: string; display_name: string }[] }),
    checkinIds.length ? supabase.from('weekly_checkins').select('id, week_start').in('id', checkinIds) : Promise.resolve({ data: [] as { id: string; week_start: string }[] }),
    coach && skipIds.length ? supabase.from('checkin_skip_requests').select('id, week_start').in('id', skipIds) : Promise.resolve({ data: [] as { id: string; week_start: string }[] }),
    boardIds.length ? supabase.from('board_items').select('id, title').in('id', boardIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    formIds.length ? supabase.from('form_requests').select('id, questionnaires(name)').in('id', formIds) : Promise.resolve({ data: [] as unknown[] }),
  ])
  const name = new Map((names.data ?? []).map((n) => [n.id, n.display_name]))
  const week = new Map([...(weeks.data ?? []), ...(skips.data ?? [])].map((w) => [w.id, w.week_start]))
  const title = new Map((board.data ?? []).map((b) => [b.id as string, b.title as string]))
  for (const f of (forms.data ?? []) as unknown as { id: string; questionnaires: { name: string } | null }[]) if (f.questionnaires) title.set(f.id, f.questionnaires.name)
  return rows.map((r) => ({ ...r, name: r.client_id ? name.get(r.client_id) ?? null : null, week: r.subject_id ? week.get(r.subject_id) : undefined,
    title: r.subject_id && ['board_posted', 'form_sent', 'form_answered'].includes(r.kind) ? title.get(r.subject_id) : undefined }))
}

// The latest alerts for the notification panel, newest first, read or not.
export async function latestAlerts(supabase: SupabaseClient, ws: string, coach: boolean, n = 12) {
  const { data, error } = await supabase.from('notifications').select(COLS).eq('workspace_id', ws).order('created_at', { ascending: false }).order('id').limit(n)
  if (error) throw new Error('load_failed')
  return withNames(supabase, (data ?? []) as AlertRow[], coach)
}
