'use client'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { EmptyState } from '@/components/PageHeader'

// A page that failed to load keeps the sidebar and offers a retry. Details stay in the server logs.
export default function CoachError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { ws } = useParams<{ ws: string }>()
  return (
    <section className="card" role="alert">
      <EmptyState icon="alert" title="This page didn't load" action={<><button type="button" className="btn" onClick={reset}>Try again</button><Link className="btn secondary" href={`/coach/${ws}`}>Go to Today</Link></>}>
        <p>Something went wrong on our side or the connection dropped. Your saved work is safe.</p>
      </EmptyState>
    </section>
  )
}
