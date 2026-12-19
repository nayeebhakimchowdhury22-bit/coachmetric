import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { ExerciseForm } from '../ExerciseForm'

export const dynamic = 'force-dynamic'

export default async function NewExercise({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  await loadCoach(ws)
  return (
    <>
      <p className="small"><Link href={`/coach/${ws}/exercises`}>← Exercises</Link></p>
      <h1>New exercise</h1>
      <section className="card">
        <ExerciseForm ws={ws} initial={{ id: null, builtIn: false, name: '', aliases: [], muscle: 'chest', equipment: 'barbell', cues: '', instructions: '', video: '' }} />
      </section>
    </>
  )
}
