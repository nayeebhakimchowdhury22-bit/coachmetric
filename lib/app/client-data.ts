import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

export type ClientListRow = {
  client_id: string; display_name: string; archived_at: string | null; last_entry: string | null; days_logged_7: number
  last_checkin_week: string | null; awaiting_review: number; last_workout: string | null
}

// Every client in the workspace through the paged coach_client_list (50 a page), up to `cap`.
// The page boundaries come from the roster itself, ordered by the database (so the collation is the
// same as the function's), which lets the pages load side by side instead of one after another.
export async function allClients(supabase: SupabaseClient, ws: string, includeArchived = false, cap = 3000): Promise<ClientListRow[]> {
  const roster = await allRows<{ id: string; display_name: string }>((a, b) => {
    let q = supabase.from('client_profiles').select('id, display_name').eq('workspace_id', ws)
    if (!includeArchived) q = q.is('archived_at', null)
    return q.order('display_name').order('id').range(a, b)
  }, cap)
  const starts: ({ name: string; id: string } | null)[] = [null]
  for (let i = 50; i < roster.length; i += 50) starts.push({ name: roster[i - 1]!.display_name, id: roster[i - 1]!.id })
  const pages = await inBatches(starts, 6, async (after) => {
    const { data, error } = await supabase.rpc('coach_client_list', { ws, include_archived: includeArchived, after_name: after?.name ?? null, after_id: after?.id ?? null, page_size: 50 })
    if (error) throw new Error('load_failed')
    return (data ?? []) as ClientListRow[]
  })
  const seen = new Set<string>()
  return pages.flat().filter((r) => !seen.has(r.client_id) && !!seen.add(r.client_id))
}

// Runs `f` over `items`, at most `n` at a time, keeping the order of the results.
export async function inBatches<T, R>(items: T[], n: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await f(items[i]!) }
  }))
  return out
}

// Reads a large table by id (keyset), 1,000 rows a request. Unlike offset paging, every request costs
// the same however far in it is. `build(after)` returns the filtered query for ids after `after`.
export async function scanById<T extends { id: string }>(build: (after: string | null) => PromiseLike<{ data: T[] | null; error: unknown }>, cap = 50000): Promise<T[]> {
  const out: T[] = []
  let after: string | null = null
  while (out.length < cap) {
    const { data, error } = await build(after)
    if (error) throw new Error('load_failed')
    const rows = data ?? []
    out.push(...rows)
    if (rows.length < 1000) break
    after = rows[rows.length - 1]!.id
  }
  return out
}

// Reads every row of a query in pages of 1,000 (the API's page size), up to a safe cap.
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, cap = 20000): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw new Error('load_failed')
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}
