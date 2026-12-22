import Link from 'next/link'
import { programmeLibrary } from '@/lib/app/motion-data'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { Editor } from '../Editor'
import { DuplicateButton } from '../DuplicateButton'
import { loadVersion } from '@/lib/app/plan-data'
import { slugOf, templateByKey } from '@/lib/app/library'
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
  const [library, v] = await Promise.all([programmeLibrary(supabase, ws), loadVersion(supabase, start.id)])
  const from = templateByKey(v.info.template_key)
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/programmes`, label: 'Programmes' }} title={p.name}
        badge={start.published_at ? null : <span className="sbadge draft">Draft</span>}
        sub={start.published_at && !from ? undefined : <>{start.published_at ? null : "You're editing an unpublished draft."}{from ? <> From the template <Link href={`/coach/${ws}/programmes/templates/${slugOf(from)}`}>{from.name}</Link>.</> : null}</>}
        actions={<><Link className="btn small secondary" href={`/coach/${ws}/programmes/${p.id}/preview`}>Preview{live ? ' and assign' : ''}</Link><DuplicateButton ws={ws} programmeId={p.id} name={p.name} /></>} />
      <Editor ws={ws} library={library} liveVersion={live?.version ?? null} defaultUnit={workspace.units === 'imperial' ? 'lb' : 'kg'} initial={{
        programmeId: p.id, name: p.name, sessions: v.sessions, plan: v.plan,
      }} />
    </>
  )
}
