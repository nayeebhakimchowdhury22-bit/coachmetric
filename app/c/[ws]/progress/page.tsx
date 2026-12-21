import Link from 'next/link'
import { loadMyClient } from '@/lib/app/context'
import { loadProgress } from '@/lib/app/progress'
import { ProgressTables } from '@/components/Progress'
import { PageHeader } from '@/components/PageHeader'
import { addDays } from '@/lib/domain/dates'
import { DETAILS, PERIODS, periodOf, summarise, signed, hm, rolling7 } from '@/lib/app/metric-detail'
import { loadMetricDetail } from '@/lib/app/metric-data'

export const dynamic = 'force-dynamic'

// Progress overview: one card per measure the client tracks, each with its figure for the period, the change on
// the period before and a small trend. A card opens the full detail view with the same period.
export default async function ClientProgress({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ p?: string; range?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase, workspace, today, client } = await loadMyClient(ws)
  // Old links used ?range=4|12|26 (weeks).
  const per = periodOf(sp.p ?? (sp.range === '12' ? '90' : sp.range === '26' ? '180' : undefined))
  const from = addDays(today, -(per.days - 1))
  const [settings, devices, p, workouts] = await Promise.all([
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', client.id),
    supabase.from('wearable_connections').select('id', { count: 'exact', head: true }).eq('client_id', client.id).neq('status', 'disconnected'),
    loadProgress(supabase, client.id, today, 8),
    supabase.from('workout_logs').select('id', { count: 'exact', head: true }).eq('client_id', client.id).gte('local_date', from).lte('local_date', today),
  ])
  const off = new Set((settings.data ?? []).filter((s) => !s.enabled).map((s) => s.metric_key))
  const weightOn = !!settings.data?.find((s) => s.metric_key === 'weight' && s.enabled)
  const defs = DETAILS.filter((d) => (d.daily ? !off.has(d.daily) && (d.key !== 'weight' || weightOn) : (devices.count ?? 0) > 0))
  const cards = await Promise.all(defs.map(async (def) => {
    const [cur, prev] = await Promise.all([
      loadMetricDetail(supabase, ws, client.id, def, from, today, workspace.units),
      loadMetricDetail(supabase, ws, client.id, def, addDays(from, -per.days), addDays(from, -1), workspace.units),
    ])
    return { def, cur, s: summarise(cur.points, prev.points, def) }
  }))
  // Device-only measures appear once there is something to show.
  const shown = cards.filter((c) => c.def.daily || c.s.logged > 0)
  const q = per.k === '30' ? '' : `?p=${per.k}`

  return (
    <div className="mdetail">
      <PageHeader title="Progress" sub={`${workouts.count ?? 0} workout${workouts.count === 1 ? '' : 's'} in the ${per.long}.`} />
      <nav className="mperiod" aria-label="Period">
        {PERIODS.map((x) => <Link key={x.k} href={`/c/${ws}/progress${x.k === '30' ? '' : `?p=${x.k}`}`} aria-current={x.k === per.k ? 'page' : undefined}>{x.label}<span className="sr">, {x.long}</span></Link>)}
      </nav>
      <ul className="pgrid" role="list" style={{ listStyle: 'none', padding: 0 }}>
        {shown.map(({ def, cur, s }) => {
          const unit = cur.unit
          const isSleep = def.key === 'sleep'
          const f = (v: number) => (isSleep ? hm(v) : `${v.toLocaleString('en-GB', { minimumFractionDigits: def.dp, maximumFractionDigits: def.dp })}${unit ? ` ${unit}` : ''}`)
          const main = def.key === 'weight' ? s.latest?.v ?? null : s.avg
          const vs = cur.points.map((x) => x.v)
          const trend = def.kind === 'line' ? rolling7(cur.points) : vs
          const nums = trend.filter((v): v is number => v !== null)
          const lo = def.kind === 'bar' ? 0 : Math.min(...nums), hi = Math.max(...nums, lo + 1e-9)
          const W = 300, H = 44, n = trend.length
          const X = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * W)
          const Y = (v: number) => H - 2 - ((v - lo) / (hi - lo || 1)) * (H - 4)
          let d = '', open = false
          trend.forEach((v, i) => { if (v === null) { open = false; return } d += `${open ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; open = true })
          return (
            <li key={def.key}>
              <Link href={`/c/${ws}/progress/${def.key}${q}`} className={`pcard${main === null ? ' empty' : ''}`}>
                <span className="pcard-top"><span>{def.label}</span><small>{def.key === 'weight' ? 'Latest' : def.avgName}</small></span>
                <strong>{main === null ? 'Nothing logged yet' : f(main)}</strong>
                <span className="pchg">{s.change === null ? `${s.logged} of ${s.days} days logged` : `${signed(s.change, def.dp, isSleep ? 'h' : unit)} ${def.key === 'weight' ? 'across the period' : 'on the period before'}`}</span>
                {nums.length ? (
                  <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
                    {def.kind === 'bar'
                      ? trend.map((v, i) => (v === null ? null : <rect key={i} className="sparkbar" x={X(i) - Math.max(1, W / n / 3)} width={Math.max(1.5, (W / n) * 0.6)} y={Y(v)} height={H - Y(v)} rx="1" />))
                      : <path className="spark" d={d} vectorEffect="non-scaling-stroke" />}
                  </svg>
                ) : null}
              </Link>
            </li>
          )
        })}
      </ul>
      {!shown.some((c) => c.s.logged) ? <p className="card notice small">Nothing logged in the {per.long}. <Link className="link" href={`/c/${ws}#daily`}>Fill in today&apos;s log</Link> and your trends appear here.</p> : null}
      <details className="card weeksum">
        <summary>Week by week</summary>
        <ProgressTables metrics={p.metrics} training={p.training} units={workspace.units} today={today} showWeight={weightOn} />
      </details>
    </div>
  )
}
