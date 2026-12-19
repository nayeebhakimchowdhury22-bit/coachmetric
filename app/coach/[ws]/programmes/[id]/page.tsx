import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { Editor } from '../Editor'
import { DuplicateButton } from '../DuplicateButton'
import { toEditorExercise } from '@/lib/app/plan-rows'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

export default async function EditProgramme({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const { supabase, workspace } = await loadCoach(ws)
  const { data: p } = await supabase.from('programmes').select('id, name, programme_versions(id, version, published_at)').eq('workspace_id', ws).eq('id', id).maybeSingle()
  if (!p) notFound()
  const versions = [...p.programme_versions].sort((a, b) => b.version - a.version)
  const start = versions[0] // the draft if there is one, otherwise the newest published version
  const live = versions.find((v) => v.published_at)
  const [{ data: library }, { data: sessions }] = await Promise.all([
    supabase.from('exercises').select('id, name, muscle_group, archived_at').order('name').limit(1000),
    supabase.from('programme_sessions').select('name, position, session_exercises(exercise_id, position, sets, rep_low, rep_high, start_kg, load_unit, effort_kind, effort, rest_seconds, tempo, alternatives, note)').eq('version_id', start.id).order('position'),
  ])
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/programmes`, label: 'Programmes' }} title={p.name}
        badge={start.published_at ? null : <span className="sbadge draft">Draft</span>}
        sub={start.published_at ? undefined : "You're editing an unpublished draft."}
        actions={<DuplicateButton ws={ws} programmeId={p.id} name={p.name} />} />
      <Editor ws={ws} library={library ?? []} liveVersion={live?.version ?? null} defaultUnit={workspace.units === 'imperial' ? 'lb' : 'kg'} initial={{
        programmeId: p.id, name: p.name,
        sessions: (sessions ?? []).map((s) => ({ name: s.name, exercises: [...s.session_exercises].sort((a, b) => a.position - b.position).map(toEditorExercise) })),
      }} />
    </>
  )
}
