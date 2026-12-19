import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { Editor } from '../Editor'

export const dynamic = 'force-dynamic'

export default async function NewProgramme({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase } = await loadCoach(ws)
  const { data: library } = await supabase.from('exercises').select('id, name, muscle_group, archived_at').order('name').limit(1000)
  return (
    <>
      <p className="small"><Link href={`/coach/${ws}/programmes`}>← Programmes</Link></p>
      <h1>New programme</h1>
      <Editor ws={ws} library={library ?? []} liveVersion={null} initial={{ programmeId: null, name: '', sessions: [] }} />
    </>
  )
}
