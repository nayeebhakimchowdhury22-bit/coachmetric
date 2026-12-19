import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

export type ClientListRow = {
  client_id: string; display_name: string; archived_at: string | null; last_entry: string | null; days_logged_7: number
  last_checkin_week: string | null; awaiting_review: number; last_workout: string | null
}

// Every client in the workspace through the paged coach_client_list (50 a page), up to `cap`.
export async function allClients(supabase: SupabaseClient, ws: string, includeArchived = false, cap = 3000): Promise<ClientListRow[]> {
  const out: ClientListRow[] = []
  let after: { name: string; id: string } | null = null
  while (out.length < cap) {
    const { data, error } = await supabase.rpc('coach_client_list', { ws, include_archived: includeArchived, after_name: after?.name ?? null, after_id: after?.id ?? null, page_size: 50 })
    if (error) throw new Error('load_failed')
    const rows = (data ?? []) as ClientListRow[]
    out.push(...rows)
    if (rows.length < 50) break
    const last = rows[rows.length - 1]!
    after = { name: last.display_name, id: last.client_id }
  }
  return out
}
