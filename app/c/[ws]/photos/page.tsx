import Link from 'next/link'
import { loadMyClient } from '@/lib/app/context'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { PhotoCompare, type PhotoRow } from '@/components/PhotoCompare'
import { PhotoPicker, type DayPhoto } from '@/components/client/PhotoPicker'

export const dynamic = 'force-dynamic'

// The client's progress photos: today's three poses, a before/after comparison and every day they added photos.
export default async function ClientPhotos({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ a?: string; b?: string; pose?: string }> }) {
  const { ws } = await params
  const { a, b, pose } = await searchParams
  const { supabase, today, client } = await loadMyClient(ws)
  const { data, error } = await supabase.from('progress_photos').select('id, local_date, pose').eq('client_id', client.id)
    .order('local_date', { ascending: false }).limit(600)
  if (error) throw new Error('load_failed')
  const rows = (data ?? []) as PhotoRow[]
  const todays: DayPhoto[] = rows.filter((r) => r.local_date === today).map((r) => ({ id: r.id, pose: r.pose }))
  return (
    <>
      <PageHeader title="Photos" sub="Only you and your coach can see these. You can remove any photo at any time." />
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Today</h2>
        <PhotoPicker ws={ws} date={today} photos={todays} readOnly={!!client.archived_at} />
        <p className="small muted" style={{ margin: 0 }}>To add photos for an earlier day, pick the day in the <Link className="link" href={`/c/${ws}#daily`}>daily check-in</Link>.</p>
      </section>
      {rows.length ? <PhotoCompare ws={ws} rows={rows} base={`/c/${ws}/photos`} a={a} b={b} pose={pose} />
        : <div className="card"><EmptyState photo="progress" title="No photos yet">Photos taken in the same spot and light every week or two show changes the scales miss.</EmptyState></div>}
    </>
  )
}
