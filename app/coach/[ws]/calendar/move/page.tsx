import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { loadCoach } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { MoveForm } from './MoveForm'
import { PageHeader } from '@/components/PageHeader'

export const dynamic = 'force-dynamic'
const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

// Move one planned session, or this and every later one. The preview comes from the same database
// function that makes the change, so what is shown is what will happen.
export default async function MoveSession({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ rule?: string; on?: string; back?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const ok = z.object({ rule: z.uuid(), on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).safeParse(sp)
  if (!ok.success) notFound()
  const { supabase, today, workspace } = await loadCoach(ws)
  const { data: rule } = await supabase.from('session_rules').select('id, client_id, client_profiles(display_name)').eq('id', ok.data.rule).maybeSingle()
  if (!rule) notFound()
  const { data: occ } = await supabase.rpc('calendar_sessions', { ws, client: rule.client_id, from_d: addDays(ok.data.on, -28), to_d: addDays(ok.data.on, 28) })
  const s = ((occ ?? []) as { rule_id: string; original_date: string; local_date: string; local_time: string; session_name: string }[])
    .find((x) => x.rule_id === ok.data.rule && x.original_date === ok.data.on)
  const back = typeof sp.back === 'string' && sp.back.startsWith(`/coach/${ws}/calendar`) ? sp.back : `/coach/${ws}/calendar`
  const who = (rule.client_profiles as unknown as { display_name: string } | null)?.display_name ?? 'Client'
  return (
    <>
      <PageHeader back={{ href: back, label: 'Calendar' }} title="Move a session" />
      {!s ? <p className="card empty">That session is no longer planned.</p> : s.local_date < today ? <p className="card notice">This session is in the past, so it can no longer be moved.</p> : (
        <>
          <p className="muted" style={{ marginTop: 0 }}><strong>{s.session_name}</strong> for {who}, planned {long(s.local_date)} at {s.local_time.slice(0, 5)}.</p>
          <section className="card">
            <MoveForm ws={ws} rule={ok.data.rule} on={ok.data.on} date={s.local_date} time={s.local_time.slice(0, 5)} today={today}
              min={addDays(ok.data.on, -28) < today ? today : addDays(ok.data.on, -28)} max={addDays(ok.data.on, 28)} back={back} />
          </section>
          <p className="small muted">Times are in {workspace.time_zone.replace('_', ' ')}. A session keeps its time on the clock when the clocks change.</p>
        </>
      )}
    </>
  )
}
