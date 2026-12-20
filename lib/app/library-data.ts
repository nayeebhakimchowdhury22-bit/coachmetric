import 'server-only'
import { catalogueVideo } from './demo-video'
import { userClient } from '@/lib/supabase/server'
import { paged } from './paged'
import { motionIndex } from './motion-data'
import type { LibraryItem } from './muscles'

type Client = Awaited<ReturnType<typeof userClient>>
type Row = { id: string; name: string; aliases: string[] | null; muscle_group: string; equipment: string; equipment_detail: string | null; level: string | null; category: string | null; target: string | null; workspace_id: string | null; catalogue_id: string | null }

export const LIB_COLS = 'id, name, aliases, muscle_group, equipment, equipment_detail, level, category, target, workspace_id, catalogue_id'

// Every exercise this person may browse in this workspace: the shared catalogue and the coach's own exercises,
// never archived ones. Row-level security already hides other workspaces; the explicit filter also keeps a person who
// belongs to two workspaces from seeing one coach's exercises inside the other's app.
export async function libraryItems(supabase: Client, ws: string): Promise<{ items: LibraryItem[]; animated: number }> {
  const [rows, motion] = await Promise.all([
    paged<Row>((a, b) => supabase.from('exercises').select(LIB_COLS).or(`workspace_id.is.null,workspace_id.eq.${ws}`).is('archived_at', null).order('name').order('id').range(a, b)),
    motionIndex(supabase, ws),
  ])
  const items = rows.map((r): LibraryItem => ({
    id: r.id, name: r.name, aliases: r.aliases ?? [], muscle_group: r.muscle_group, equipment: r.equipment, equipment_detail: r.equipment_detail,
    level: r.level, category: r.category, target: r.target, animated: motion.has(r.id) && !motion.get(r.id)!.hidden, own: r.workspace_id === ws,
    video: !!catalogueVideo(r.catalogue_id),
  }))
  return { items, animated: items.filter((i) => i.animated || i.video).length }
}
