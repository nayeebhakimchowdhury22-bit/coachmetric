import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Count } from './board'

export const ITEM_COLS = 'id, kind, title, body, link_url, starts_at, ends_at, time_zone, place, audience, status, pinned, published_at, updated_at'

// Answer counts (never names) for items the caller can see. The database checks access for each item.
export async function loadCounts(supabase: SupabaseClient, ws: string, ids: string[]): Promise<Count[]> {
  if (!ids.length) return []
  const out: Count[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.rpc('board_counts', { ws, items: ids.slice(i, i + 200) })
    if (error) throw new Error('load_failed')
    out.push(...((data ?? []) as Count[]).map((c) => ({ ...c, n: Number(c.n) })))
  }
  return out
}
