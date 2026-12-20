import Link from 'next/link'
import '@/app/wearables.css'
import { loadCoach } from '@/lib/app/context'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { PROVIDER, PROVIDERS, isProvider } from '@/lib/wearables/catalogue'
import { RULES } from '@/lib/wearables/alerts'
import { loadInsights, type InsightRow } from '@/lib/wearables/insights'
import { ago } from '@/lib/wearables/data'
import { ProviderMark } from '@/components/wearables/ProviderMark'
import { AlertActions, RuleRow } from '@/components/wearables/AlertActions'
import { Sparkline } from '@/components/Sparkline'
import { initials } from '@/components/clients/bits'
import { Icon } from '@/components/Icon'

export const dynamic = 'force-dynamic'

const RANGES = [7, 14, 30, 90]
const short = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const n = (v: number | null, dp = 0, unit = '') => (v === null ? <span className="na">–</span> : <>{v.toLocaleString('en-GB', { maximumFractionDigits: dp, minimumFractionDigits: dp })}{unit}</>)
const status = (r: InsightRow) => (r.syncIssue ? { k: 'sync', label: 'Sync issue', tone: 'skip' } : r.alerts.length ? { k: 'attention', label: 'Needs attention', tone: 'overdue' }
  : r.covered < Math.min(4, r.days) ? { k: 'data', label: 'Little data', tone: 'draft' } : { k: 'ok', label: 'On track', tone: 'reviewed' })

// Wearable insights: who is connected, who needs a conversation, and the numbers behind it.
// Built only from what each client has chosen to share; a client who shares nothing does not appear.
export default async function WearableInsights({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase, today } = await loadCoach(ws)
  const range = RANGES.includes(Number(sp.range)) ? Number(sp.range) : 14
  const view = sp.view === 'settings' ? 'settings' : 'overview'
  const { rows, demo, settings, hidden, from } = await loadInsights(supabase, ws, today, range)
  const q = (sp.q ?? '').trim().toLowerCase()
  const filtered = rows.filter((r) => (!q || r.name.toLowerCase().includes(q))
    && (!isProvider(sp.provider) || r.providers.includes(sp.provider))
    && (!sp.status || status(r).k === sp.status)
    && (!sp.sync || (sp.sync === 'issue' ? r.syncIssue : !r.syncIssue))
    && (!sp.adherence || (r.adherence !== null && (sp.adherence === 'low' ? r.adherence < 50 : sp.adherence === 'mid' ? r.adherence >= 50 && r.adherence < 80 : r.adherence >= 80))))
  const alerts = filtered.flatMap((r) => r.alerts)
  const adh = rows.map((r) => r.adherence).filter((v): v is number => v !== null)
  const sl = rows.map((r) => r.sleepH).filter((v): v is number => v !== null)
  const base = `/coach/${ws}/wearables`
  const qs = (patch: Record<string, string | null>) => { const u = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]); return `${base}?${u}` }

  const card = (a: (typeof alerts)[number]) => (
                <article key={`${a.client}-${a.fingerprint}`} className={`walert card ${a.tone}`}>
                  <div className="spread"><h3>{a.name}: {a.title}</h3><span className="small muted">{short(a.from)} to {short(a.to)}</span></div>
                  <p style={{ margin: '2px 0' }}>{a.reason}</p>
                  <ul>{a.evidence.slice(0, 4).map((e) => <li key={e}>{e}</li>)}{a.evidence.length > 4 ? <li className="muted">and {a.evidence.length - 4} more days</li> : null}</ul>
                  <p className="sugg"><strong>Conversation starter:</strong> {a.suggestion}</p>
                  <div className="acts">
                    <Link className="btn secondary" href={`/coach/${ws}/clients/${a.client}?tab=wearables`}>View client</Link>
                    <Link className="btn secondary" href={`/coach/${ws}/messages/${a.client}`}><Icon name="message" size={14} /> Message client</Link>
                    <AlertActions ws={ws} client={a.client} fingerprint={a.fingerprint} rule={a.rule} today={today} />
                  </div>
                </article>
  )
  return (
    <div className="wearables">
      <PageHeader title="Wearable insights" sub={`Device data your clients chose to share, ${short(from)} to ${short(today)}.`}
        actions={<nav className="segl wview" aria-label="View"><Link href={base} aria-current={view === 'overview' ? 'page' : undefined}>Overview</Link><Link href={`${base}?view=settings`} aria-current={view === 'settings' ? 'page' : undefined}>Alert settings</Link></nav>} />
      {demo ? <p className="demoband" role="note"><span className="demotag">Demo</span> Some clients here have invented demonstration data (marked Demo). It did not come from real devices.</p> : null}

      {view === 'settings' ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>When to flag a client</h2>
          <p className="advisory">Trend alerts compare a client with their own previous 28 days and wait until there are at least 14 days of baseline and 5 recent days of data. Each issue is flagged once; marking it reviewed keeps it quiet until a new episode starts.</p>
          <div className="wscroll"><table className="wtable"><tbody>
            {RULES.map((x) => { const s = settings.find((y) => y.rule === x.rule)!; return <RuleRow key={x.rule} ws={ws} rule={x.rule} label={x.label} thresholdLabel={x.thresholdLabel} unit={x.unit} daysLabel={x.daysLabel} setting={{ enabled: s.enabled, threshold: s.threshold, days: s.days }} /> })}
          </tbody></table></div>
        </section>
      ) : !rows.length ? (
        <EmptyState icon="watch" title="No shared device data yet">
          Clients connect WHOOP and other devices from Connected devices in their app, and choose what you can see. {hidden ? `${hidden} active client${hidden === 1 ? ' has' : 's have'} not shared any device data.` : ''}
        </EmptyState>
      ) : (<>
        <div className="wkpis" aria-label="Summary">
          <Link className="wkpi card" href={qs({ status: null, sync: null })}><span className="small muted">Clients with a connected device</span><b>{rows.length}</b><span className="muted">{hidden ? `${hidden} not sharing` : 'all clients sharing'}</span></Link>
          <Link className={`wkpi card${rows.filter((r) => r.alerts.length).length ? ' warn' : ''}`} href={qs({ status: 'attention' })}><span className="small muted">Need attention</span><b>{rows.filter((r) => r.alerts.length).length}</b><span className="muted">{alerts.length} open alert{alerts.length === 1 ? '' : 's'}</span></Link>
          <div className="wkpi card"><span className="small muted">Average step target adherence</span><b>{adh.length ? `${Math.round(adh.reduce((a, b) => a + b, 0) / adh.length)}%` : '–'}</b><span className="muted">{adh.length} with a step target</span></div>
          <div className="wkpi card"><span className="small muted">Average sleep</span><b>{sl.length ? `${(sl.reduce((a, b) => a + b, 0) / sl.length).toFixed(1)} h` : '–'}</b><span className="muted">last {range} days</span></div>
          <Link className="wkpi card" href={qs({ status: 'attention' })}><span className="small muted">Declining recovery</span><b>{rows.filter((r) => r.alerts.some((a) => a.rule === 'recovery_decline')).length}</b><span className="muted">against their own baseline</span></Link>
          <Link className={`wkpi card${rows.filter((r) => r.syncIssue).length ? ' warn' : ''}`} href={qs({ sync: 'issue' })}><span className="small muted">Synchronisation issues</span><b>{rows.filter((r) => r.syncIssue).length}</b><span className="muted">need the client to act</span></Link>
        </div>

        {alerts.length ? (
          <section aria-labelledby="al-h" style={{ marginBottom: 18 }}>
            <h2 id="al-h" className="sectitle">Alerts</h2>
            <p className="advisory">Prompts for a conversation, based only on shared device data. They are not medical advice, don’t show cause and effect, and never change a programme.</p>
            <div className="walerts">
              {alerts.slice(0, 4).map(card)}
              {alerts.length > 4 ? (
                <details className="wmore">
                  <summary>Show {Math.min(alerts.length, 40) - 4} more alert{alerts.length === 5 ? '' : 's'}</summary>
                  <div className="walerts">{alerts.slice(4, 40).map(card)}</div>
                </details>
              ) : null}
            </div>
          </section>
        ) : null}

        <section className="card" aria-labelledby="mon-h">
          <h2 id="mon-h" style={{ marginTop: 0 }}>Clients</h2>
          <form className="wfilters" method="get" action={base} role="search">
            <label>Client<input name="q" defaultValue={sp.q ?? ''} placeholder="Search by name" /></label>
            <label>Provider<select name="provider" defaultValue={sp.provider ?? ''}><option value="">Any</option>{PROVIDERS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select></label>
            <label>Attention<select name="status" defaultValue={sp.status ?? ''}><option value="">Any</option><option value="attention">Needs attention</option><option value="sync">Sync issue</option><option value="data">Little data</option><option value="ok">On track</option></select></label>
            <label>Step adherence<select name="adherence" defaultValue={sp.adherence ?? ''}><option value="">Any</option><option value="low">Under 50%</option><option value="mid">50 to 79%</option><option value="high">80% or more</option></select></label>
            <label>Sync<select name="sync" defaultValue={sp.sync ?? ''}><option value="">Any</option><option value="issue">Has an issue</option><option value="ok">Healthy</option></select></label>
            <label>Period<select name="range" defaultValue={String(range)}>{RANGES.map((r) => <option key={r} value={r}>Last {r} days</option>)}</select></label>
            <button className="btn secondary">Apply</button>
            {Object.keys(sp).some((k) => k !== 'range' && k !== 'view') ? <Link className="link small" href={`${base}?range=${range}`}>Clear</Link> : null}
          </form>
          <p className="small muted" style={{ margin: '0 0 8px' }}>One coach per workspace, so every client here is yours. A dash means the client doesn’t share that measurement or nothing was recorded.</p>
          <div className="wscroll">
            <table className="wtable">
              <thead><tr><th>Client</th><th>Device</th><th>Steps / day</th><th>Step target</th><th>Sleep</th><th>Recovery</th><th>Resting HR</th><th>HRV trend</th><th>Weight</th><th>Last sync</th><th>Status</th></tr></thead>
              <tbody>
                {filtered.map((r) => {
                  const st = status(r)
                  return (
                    <tr key={r.client}>
                      <td><span className="who"><span className="avatar" aria-hidden="true">{initials(r.name)}</span><Link href={`/coach/${ws}/clients/${r.client}?tab=wearables`}>{r.name}</Link>{r.demo ? <span className="demotag">Demo</span> : null}</span></td>
                      <td><span style={{ display: 'inline-flex', gap: 4 }}>{r.providers.map((p) => <ProviderMark key={p} provider={p} size="sm" />)}</span> <span className="small muted">{r.providers.map((p) => PROVIDER[p].label).join(', ')}</span></td>
                      <td><span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>{n(r.steps)}{r.spark.filter((v) => v !== null).length > 2 ? <Sparkline values={r.spark} width={64} height={20} /> : null}</span></td>
                      <td>{r.adherence === null ? <span className="na">{r.stepTarget ? '–' : 'No target'}</span> : <span className="adh"><i style={{ ['--w' as string]: `${r.adherence}%` }} />{r.adherence}%</span>}</td>
                      <td>{n(r.sleepH, 1, ' h')}</td>
                      <td>{r.recovery ? <span title={`${PROVIDER[r.recovery.provider].label} ${r.recovery.label.toLowerCase()}, last 7 days`}>{r.recovery.value}{r.recovery.label === 'Recovery' ? '%' : ''} <span className="small muted">{PROVIDER[r.recovery.provider].mark}</span></span> : <span className="na">–</span>}</td>
                      <td>{n(r.restingHr, 0, ' bpm')}</td>
                      <td>{r.hrvTrend === null ? <span className="na">–</span> : <span className={r.hrvTrend >= 0 ? 'trendup' : 'trenddown'} title="Last 7 days against the 4 weeks before, same device">{r.hrvTrend > 0 ? '+' : ''}{r.hrvTrend}%</span>}</td>
                      <td>{r.weightChange === null ? n(r.weight, 1, ' kg') : <>{n(r.weight, 1, ' kg')} <span className="small muted">({r.weightChange > 0 ? '+' : ''}{r.weightChange})</span></>}</td>
                      <td className="small">{ago(r.lastSync)}</td>
                      <td><span className={`sbadge ${st.tone}`}>{st.label}</span></td>
                    </tr>
                  )
                })}
                {!filtered.length ? <tr><td colSpan={11} className="muted">No clients match these filters.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>
      </>)}
    </div>
  )
}
