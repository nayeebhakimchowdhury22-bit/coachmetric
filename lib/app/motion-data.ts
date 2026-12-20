import 'server-only'
import { notFound } from 'next/navigation'
import { userClient } from '@/lib/supabase/server'
import { paged } from './paged'

type Client = Awaited<ReturnType<typeof userClient>>
export type MotionLink = { asset: string; catalogue_id: string; hidden: boolean }

// Exercise id -> its live animation in this workspace. Clients never get hidden ones (the database leaves them out).
// A failure just means no demonstrations are shown; the written cues still are.
export async function motionIndex(supabase: Client, ws: string): Promise<Map<string, MotionLink>> {
  const { data, error } = await supabase.rpc('motion_index', { ws })
  if (error || !Array.isArray(data)) return new Map()
  return new Map((data as { exercise_id: string; asset_id: string; catalogue_id: string; hidden: boolean }[])
    .map((r) => [r.exercise_id, { asset: r.asset_id, catalogue_id: r.catalogue_id, hidden: r.hidden }]))
}

export async function isMotionAdmin(supabase: Client): Promise<boolean> {
  const { data } = await supabase.rpc('is_motion_admin')
  return data === true
}

// Platform admins only (with MFA); anyone else gets the ordinary Not found page.
export async function requireMotionAdmin() {
  const supabase = await userClient()
  if (!(await isMotionAdmin(supabase))) notFound()
  return supabase
}

type LibRow = { id: string; name: string; muscle_group: string; archived_at: string | null; workspace_id: string | null; catalogue_id: string | null; equipment_detail: string | null }

// The exercises offered in the programme editor. The 1,500-movement catalogue is browsed on the Exercises page;
// the editor offers the original built-ins, the workspace's own exercises, and catalogue movements this coach has
// starred or this workspace already uses (so every saved programme still shows its exercises). A catalogue name
// that repeats another exercise's name carries its equipment, so the two can be told apart.
export async function programmeLibrary(supabase: Client, ws: string): Promise<LibRow[]> {
  const cols = 'id, name, muscle_group, archived_at, workspace_id, catalogue_id, equipment_detail'
  const [base, favs, used] = await Promise.all([
    paged<LibRow>((a, b) => supabase.from('exercises').select(cols).is('catalogue_id', null).order('name').order('id').range(a, b)),
    paged<{ exercise_id: string }>((a, b) => supabase.from('exercise_favourites').select('exercise_id').order('exercise_id').range(a, b)),
    paged<{ exercise_id: string; alternatives: string[] | null }>((a, b) => supabase.from('session_exercises').select('exercise_id, alternatives').eq('workspace_id', ws).order('id').range(a, b), 20000),
  ])
  const have = new Set(base.map((r) => r.id))
  const want = [...new Set([...favs.map((f) => f.exercise_id), ...used.flatMap((u) => [u.exercise_id, ...(u.alternatives ?? [])])])].filter((id) => !have.has(id))
  const extra: LibRow[] = []
  for (let i = 0; i < want.length; i += 200) {
    const { data } = await supabase.from('exercises').select(cols).in('id', want.slice(i, i + 200))
    extra.push(...((data ?? []) as LibRow[]))
  }
  const names = new Set(base.map((r) => r.name.toLowerCase()))
  const label = (r: LibRow) => (r.catalogue_id && names.has(r.name.toLowerCase()) && r.equipment_detail ? { ...r, name: `${r.name} (${r.equipment_detail})` } : r)
  return [...base, ...extra.map(label)].sort((a, b) => a.name.localeCompare(b.name, 'en-GB', { sensitivity: 'base' }))
}
