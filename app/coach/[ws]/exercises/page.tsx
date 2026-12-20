import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { ExerciseLibrary } from './ExerciseLibrary'
import type { CatalogueRow } from '@/lib/app/exercises'
import { PageHeader } from '@/components/PageHeader'
import { paged } from '@/lib/app/paged'
import { isMotionAdmin, motionIndex } from '@/lib/app/motion-data'

export const dynamic = 'force-dynamic'

// CM10 catalogue: built-in and workspace exercises, the coach's favourites, what is in recent
// programmes and what is in a plan a client has right now.
export default async function Exercises({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const [ex, fav, open, recent, motion, admin] = await Promise.all([
    paged<CatalogueRow>((a, b) => supabase.from('exercises').select('id, name, aliases, muscle_group, equipment, source, review_status, archived_at, video_url, catalogue_id, equipment_detail').order('name').order('id').range(a, b)),
    supabase.from('exercise_favourites').select('exercise_id'),
    supabase.from('programme_assignments').select('version_id').eq('workspace_id', ws).is('ends_on', null).limit(500),
    supabase.from('programme_versions').select('id').eq('workspace_id', ws).gte('created_at', since).limit(200),
    motionIndex(supabase, ws),
    isMotionAdmin(supabase),
  ])
  const inVersions = async (ids: string[]) => {
    if (!ids.length) return new Set<string>()
    const { data } = await supabase.from('session_exercises').select('exercise_id, programme_sessions!inner(version_id)')
      .eq('workspace_id', ws).in('programme_sessions.version_id', ids).limit(2000)
    return new Set((data ?? []).map((r) => r.exercise_id as string))
  }
  const [inPlan, used] = await Promise.all([
    inVersions([...new Set((open.data ?? []).map((r) => r.version_id as string))]),
    inVersions((recent.data ?? []).map((r) => r.id as string)),
  ])
  const favs = new Set((fav.data ?? []).map((r) => r.exercise_id as string))
  const rows: CatalogueRow[] = ex.map((r) => ({ ...r, aliases: r.aliases ?? [], favourite: favs.has(r.id), recent: used.has(r.id), in_plan: inPlan.has(r.id), animated: motion.has(r.id) }))

  return (
    <>
      <PageHeader title="Exercises" sub="Editing a built-in exercise makes your own copy. Catalogue exercises with an approved animation appear in the programme builder; star any other to add it there too."
        actions={<>{admin ? <Link className="btn secondary" href="/admin/motion">Review animations</Link> : null}<Link className="btn" href={`/coach/${ws}/exercises/new`}>New exercise</Link></>} />
      <ExerciseLibrary ws={ws} rows={rows} />
    </>
  )
}
