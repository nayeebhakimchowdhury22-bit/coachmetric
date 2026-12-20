// Supabase returns at most 1,000 rows per request. Reads every page of an ordered query, up to `max` rows.
// The query must have a stable order (for example by id or name then id) so pages don't overlap.
export async function paged<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>, max = 10000, size = 1000): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < max; from += size) {
    const { data, error } = await page(from, Math.min(from + size, max) - 1)
    if (error) throw new Error('load_failed')
    const rows = (Array.isArray(data) ? data : []) as T[]
    out.push(...rows)
    if (rows.length < size) break
  }
  return out
}
