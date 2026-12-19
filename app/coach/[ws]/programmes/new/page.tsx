import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { starterSessions } from '@/lib/app/plan'
import { Editor } from '../Editor'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

export default async function NewProgramme({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ starter?: string }> }) {
  const { ws } = await params
  const { starter } = await searchParams
  const { supabase, workspace } = await loadCoach(ws)
  const { data: library } = await supabase.from('exercises').select('id, name, muscle_group, archived_at, workspace_id').order('name').limit(1000)
  const useStarter = starter === 'upper-lower'
  const sessions = useStarter ? starterSessions(library ?? []) : []
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/programmes`, label: 'Programmes' }} title={useStarter ? 'New programme from the upper/lower starter' : 'New programme'}
        sub={useStarter
          ? 'Four sessions with sets, reps, effort, rest and alternatives filled in. Change anything, then save a draft or publish. Nothing is saved until you do.'
          : <>Starting blank. <Link href={`/coach/${ws}/programmes/new?starter=upper-lower`}>Use the four-session upper/lower starter instead</Link>.</>} />
      <Editor key={useStarter ? 'starter' : 'blank'} ws={ws} library={library ?? []} liveVersion={null} defaultUnit={workspace.units === 'imperial' ? 'lb' : 'kg'}
        initial={{ programmeId: null, name: useStarter ? 'Upper/lower 4 days' : '', sessions }} />
    </>
  )
}
