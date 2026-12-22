import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadMyClient, isoDate } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { DETAILS, PERIODS, detailOf, periodOf, summarise, signed, hm } from '@/lib/app/metric-detail'
import { loadMetricDetail, lastNight, PROVIDER_NAMES } from '@/lib/app/metric-data'
import { MetricChart } from '@/components/client/MetricChart'
import { PageHeader } from '@/components/PageHeader'


export const dynamic = 'force-dynamic'

const tm = (iso: string, tz: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })
const dLong = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

// One measure in full: current value, change, period, interactive chart, sources. The period carries over when
// switching measure, so comparing steps and sleep over 90 days is two taps.
export default async function MetricDetail({ params, searchParams }: { params: Promise<{ ws: string; metric: string }>; searchParams: Promise<{ p?: string; d?: string; from?: string }> }) {
  const { ws, metric } = await params
  const sp = await searchParams
  const def = detailOf(metric)
  if (!def) notFound()
  const { supabase, workspace, today, client } = await loadMyClient(ws)
  const per = periodOf(sp.p)
  const from = addDays(today, -(per.days - 1))
  const [cur, prev, first, settings, night, devices] = await Promise.all([
    loadMetricDetail(supabase, ws, client.id, def, from, today, workspace.units),
    loadMetricDetail(supabase, ws, client.id, def, addDays(from, -per.days), addDays(from, -1), workspace.units),
    supabase.from('metric_observations').select('local_date').eq('client_id', client.id).order('local_date').limit(1).maybeSingle(),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', client.id),
    def.key === 'sleep' ? lastNight(supabase, ws, client.id, today) : Promise.resolve(null),
    supabase.from('wearable_connections').select('id', { count: 'exact', head: true }).eq('client_id', client.id).neq('status', 'disconnected'),
  ])
  const off = new Set((settings.data ?? []).filter((s) => !s.enabled).map((s) => s.metric_key))
  const s = summarise(cur.points, prev.points, def)
  const unit = cur.unit
  const isSleep = def.key === 'sleep'
  const fmt = (v: number) => (isSleep ? hm(v) : `${v.toLocaleString('en-GB', { minimumFractionDigits: def.dp, maximumFractionDigits: def.dp })}${unit ? ` ${unit}` : ''}`)
  const headline = def.key === 'weight'
    ? { v: s.latest ? fmt(s.latest.v!) : '–', l: s.latest ? `Latest · ${dLong(s.latest.d)}` : `No entries in the ${per.long}` }
    : { v: s.avg === null ? '–' : fmt(s.avg), l: `${def.avgName} · ${per.long}` }
  const older = first.data?.local_date ?? today
  const periods = PERIODS.filter((x) => x.days <= 90 || older <= addDays(today, -(x.days / 2)))
  // Measures this client can open: their daily-log ones that are switched on, plus device ones with data.
  const avail = DETAILS.filter((d) => (d.daily && !off.has(d.daily)) || d.key === def.key || (!d.daily && !!d.wearable && (devices.count ?? 0) > 0))
  const chg = s.change === null ? null : signed(s.change, def.dp, isSleep ? 'h' : unit)
  const initial = sp.d && isoDate.safeParse(sp.d).success ? sp.d : undefined
  // Opened from a Daily log editor: the way back is that day's log, and the day stays chosen while periods change.
  const fromLog = sp.from === 'log'
  const keep = (k: string) => { const x = new URLSearchParams(); if (k !== '30') x.set('p', k); if (fromLog) { if (initial) x.set('d', initial); x.set('from', 'log') } const t = x.toString(); return t ? `?${t}` : '' }

  return (
    <div className="mdetail">
      <PageHeader crumbs={fromLog ? [{ href: `/c/${ws}${initial && initial !== today ? `?date=${initial}` : ''}#daily`, label: 'Daily log' }] : [{ href: `/c/${ws}/progress${per.k === '30' ? '' : `?p=${per.k}`}`, label: 'Progress' }]} title={def.label} />
      <nav className="mswitch" aria-label="Measures">
        {avail.map((d) => <Link key={d.key} href={`/c/${ws}/progress/${d.key}${keep(per.k)}`} aria-current={d.key === def.key ? 'page' : undefined}>{d.label}</Link>)}
      </nav>
      <nav className="mperiod" aria-label="Period">
        {periods.map((x) => <Link key={x.k} href={`/c/${ws}/progress/${def.key}${keep(x.k)}`} aria-current={x.k === per.k ? 'page' : undefined}>{x.label}<span className="sr">, {x.long}</span></Link>)}
      </nav>

      {isSleep ? (
        night ? (
          <section className="night" aria-labelledby="night-h">
            <div className="night-top">
              <div>
                <h2 id="night-h">Last night</h2>
                <p className="night-date">{dLong(night.date)} · from {PROVIDER_NAMES[night.provider] ?? night.provider}{night.demo ? ' (demo connection)' : ''}</p>
              </div>
              <strong className="night-dur">{hm(night.minutes / 60)}</strong>
            </div>
            {night.bed && night.wake ? (
              <dl className="night-times"><div><dt>Bedtime</dt><dd>{tm(night.bed, night.tz)}</dd></div><div><dt>Woke</dt><dd>{tm(night.wake, night.tz)}</dd></div></dl>
            ) : null}
            {night.stages.length ? (
              <div className="night-stages">
                <div className="stagebar" role="img" aria-label={night.stages.map((x) => `${x.label} ${hm(x.min / 60)}`).join(', ')}>
                  {night.stages.map((x) => <span key={x.k} className={`st-${x.k}`} style={{ flexGrow: x.min }} />)}
                </div>
                <ul className="stagekey">{night.stages.map((x) => <li key={x.k}><span className={`k st-${x.k}`} aria-hidden="true" />{x.label} <b>{hm(x.min / 60)}</b></li>)}</ul>
                <p className="small muted">Totals for each stage as your device reported them. The order of stages through the night isn&apos;t sent, so no timeline is shown.</p>
              </div>
            ) : <p className="small muted">Your device didn&apos;t send sleep stages for this night.</p>}
          </section>
        ) : (
          <p className="night none">{s.latest ? <>Last logged: <strong>{hm(s.latest.v!)}</strong> on {dLong(s.latest.d)}, entered by you. </> : null}Bedtime, wake time and stages appear here when a <Link href={`/c/${ws}/devices`}>connected device</Link> records your sleep.</p>
        )
      ) : null}

      <section className="mcard" aria-label={`${def.label} chart`}>
        <MetricChart ws={ws} name={def.label} unit={isSleep ? 'h' : unit} dp={def.dp} kind={def.kind} domain={def.domain} points={cur.points} sleep={isSleep}
          summaryValue={headline.v} summaryLabel={headline.l} providers={PROVIDER_NAMES} initialDate={initial} />
        <dl className="mstats">
          <div><dt>{def.key === 'weight' ? '7-day average change' : 'Change on the period before'}</dt><dd className={s.change === null ? 'muted' : ''}>{chg ?? 'Not enough data'}</dd></div>
          <div><dt>Days with an entry</dt><dd>{s.logged}<span className="of"> of {s.days}</span></dd></div>
          {s.target !== null ? <div><dt>Days at target</dt><dd>{s.hit ?? 0}<span className="of"> of {s.logged}</span></dd></div> : null}
          {cur.demo ? <div><dt>Device data</dt><dd>Demo connection</dd></div> : null}
        </dl>
      </section>
      <p className="small muted msrc">Your own entries come first. Where you didn&apos;t log a day, a connected device&apos;s reading is shown and labelled with the device. Nothing is estimated.</p>
    </div>
  )
}
