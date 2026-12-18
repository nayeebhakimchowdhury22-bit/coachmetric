import Link from 'next/link'
import { loadMyClient, isoDate } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { fromKg, weightUnit } from '@/lib/domain/units'
import { MetricDay, type MetricRow } from './MetricDay'

export const dynamic = 'force-dynamic'

const fmt = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

export default async function ClientToday({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ date?: string }> }) {
  const { ws } = await params
  const { date: asked } = await searchParams
  const { supabase, workspace, today, client } = await loadMyClient(ws)
  const earliest = addDays(today, -30)
  const date = asked && isoDate.safeParse(asked).success && asked <= today && asked >= earliest ? asked : today
  const lastWeek = addDays(weekStart(today), -7)

  const [defs, settings, obs, targets, lastCheckin, unread] = await Promise.all([
    supabase.from('metric_definitions').select('key, label, unit, min_value, max_value, step').order('key'),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', client.id),
    supabase.from('metric_observations').select('metric_key, value, version').eq('client_id', client.id).eq('local_date', date),
    supabase.from('client_targets').select('metric_key, target').eq('client_id', client.id).lte('starts_on', date).or(`ends_on.is.null,ends_on.gte.${date}`),
    supabase.from('weekly_checkins').select('id').eq('client_id', client.id).eq('week_start', lastWeek).maybeSingle(),
    supabase.from('checkin_reviews').select('checkin_id').is('acknowledged_at', null).limit(5),
  ])
  if (defs.error || settings.error || obs.error) throw new Error('load_failed')

  const off = new Set((settings.data ?? []).filter((s) => !s.enabled).map((s) => s.metric_key))
  const order = ['weight', 'steps', 'sleep_hours', 'energy', 'hunger']
  const rows: MetricRow[] = (defs.data ?? [])
    .filter((d) => !off.has(d.key))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    .map((d) => {
      const o = obs.data?.find((x) => x.metric_key === d.key)
      const t = targets.data?.find((x) => x.metric_key === d.key)
      const isW = d.key === 'weight'
      const conv = (v: number) => (isW ? fromKg(v, workspace.units) : v)
      return {
        key: d.key, label: d.label, unit: isW ? weightUnit(workspace.units) : d.unit === '1–5' || d.unit === 'steps' ? '' : d.unit ?? '',
        min: conv(Number(d.min_value)), max: conv(Number(d.max_value)), step: Number(d.step),
        value: o ? conv(Number(o.value)) : null, version: o?.version ?? null, target: t ? Number(t.target) : null,
      }
    })

  const archived = !!client.archived_at
  return (
    <>
      <h1>{date === today ? 'Today' : fmt(date)}</h1>
      {archived ? <p className="card notice">Your coach has paused your account. You can still see your history.</p> : null}
      {unread.data?.length ? (
        <Link href={`/c/${ws}/checkin`} className="card notice" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
          <strong>Your coach sent feedback.</strong> <span className="muted">Tap to read it.</span>
        </Link>
      ) : null}
      {!lastCheckin.data && !archived ? (
        <Link href={`/c/${ws}/checkin`} className="card notice" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
          <strong>Last week's check-in is ready.</strong> <span className="muted">It takes about a minute.</span>
        </Link>
      ) : null}

      <nav className="spread noprint" aria-label="Choose a day">
        {date > earliest ? <Link className="link" href={`/c/${ws}?date=${addDays(date, -1)}`}>← Previous day</Link> : <span />}
        {date < today ? <Link className="link" href={date === addDays(today, -1) ? `/c/${ws}` : `/c/${ws}?date=${addDays(date, 1)}`}>Next day →</Link> : null}
      </nav>
      <p className="small">{date === today ? fmt(date) + '. ' : ''}Fill in what you have. Leave anything you didn't measure empty.</p>
      <MetricDay key={date} ws={ws} date={date} rows={rows} readOnly={archived} />
    </>
  )
}
