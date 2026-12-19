import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { ExerciseLibrary } from './ExerciseLibrary'
import type { CatalogueRow } from '@/lib/app/exercises'

export const dynamic = 'force-dynamic'

// CM10 catalogue: built-in and workspace exercises, the coach's favourites, what is in recent
// programmes and what is in a plan a client has right now.
export default async function Exercises({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const [ex, fav, open, recent] = await Promise.all([
    supabase.from('exercises').select('id, name, aliases, muscle_group, equipment, source, review_status, archived_at, video_url').order('name').limit(1000),
    supabase.from('exercise_favourites').select('exercise_id'),
    supabase.from('programme_assignments').select('version_id').eq('workspace_id', ws).is('ends_on', null).limit(500),
    supabase.from('programme_versions').select('id').eq('workspace_id', ws).gte('created_at', since).limit(200),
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
  const rows: CatalogueRow[] = (ex.data ?? []).map((r) => ({ ...r, aliases: r.aliases ?? [], favourite: favs.has(r.id), recent: used.has(r.id), in_plan: inPlan.has(r.id) })) as CatalogueRow[]

  return (
    <>
      <div className="spread">
        <div>
          <h1 style={{ marginBottom: 4 }}>Exercises</h1>
          <p style={{ marginTop: 0 }} className="muted">Built-in exercises are shared and stay as they are. Editing one makes your own copy.</p>
        </div>
        <Link className="btn small" href={`/coach/${ws}/exercises/new`}>New exercise</Link>
      </div>
      <ExerciseLibrary ws={ws} rows={rows} />
    </>
  )
}
