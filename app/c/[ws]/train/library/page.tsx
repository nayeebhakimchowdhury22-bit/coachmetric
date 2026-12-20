import { loadMyClient } from '@/lib/app/context'
import { libraryItems } from '@/lib/app/library-data'
import { parseQuery } from '@/lib/app/muscles'
import { PageHeader } from '@/components/PageHeader'
import { MuscleLibrary } from './MuscleLibrary'
import '@/app/library.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Muscle map and exercise library' }

// Training → Muscle map & exercise library. The whole permitted catalogue arrives once; choosing muscles and
// filters then happens in the page, so results change in place without a reload.
export default async function Library({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase } = await loadMyClient(ws)
  const { items, animated } = await libraryItems(supabase, ws)
  return (
    <div className="mlibpage">
      <PageHeader title="Muscle map" sub="Choose a muscle to find exercises for it." back={{ href: `/c/${ws}/train`, label: 'Train' }} />
      <MuscleLibrary ws={ws} items={items} initial={parseQuery(sp)} animated={animated} />
    </div>
  )
}
