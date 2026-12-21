import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { VIDEO_BUCKET } from './video'

// Removes from Storage the files of videos that no longer exist (removed, replaced, or whose client or check-in
// was erased), as the workspace owner. Storage files can't be deleted from SQL, so the database queues them and
// this empties the queue. The database only forgets a file once Storage no longer has it. Never throws.
export async function drainVideoPurge(supabase: SupabaseClient, ws: string): Promise<number> {
  try {
    const { data, error } = await supabase.rpc('video_purge_list', { ws })
    const paths = (data as string[] | null) ?? []
    if (error || !paths.length) return 0
    await supabase.storage.from(VIDEO_BUCKET).remove(paths)
    const done = await supabase.rpc('video_purge_done', { ws, paths })
    return (done.data as number | null) ?? 0
  } catch {
    return 0
  }
}
