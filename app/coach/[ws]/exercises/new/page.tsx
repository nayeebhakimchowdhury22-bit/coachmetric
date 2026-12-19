import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { ExerciseForm } from '../ExerciseForm'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'

export default async function NewExercise({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  await loadCoach(ws)
  return (
    <>
      <PageHeader back={{ href: `/coach/${ws}/exercises`, label: 'Exercises' }} title="New exercise" sub="Add your own exercise with cues and an optional demonstration link." />
      <section className="card">
        <ExerciseForm ws={ws} initial={{ id: null, builtIn: false, name: '', aliases: [], muscle: 'chest', equipment: 'barbell', cues: '', instructions: '', video: '' }} />
      </section>
    </>
  )
}
