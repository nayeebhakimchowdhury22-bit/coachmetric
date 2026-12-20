import Link from 'next/link'
import { notFound } from 'next/navigation'
import '@/app/wearables.css'
import { loadMyClient } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { PROVIDER, METRIC, isProvider, type MetricKey, type ProviderKey } from '@/lib/wearables/catalogue'
import { loadConnections, loadPrefs, statusLabel, ago } from '@/lib/wearables/data'
import { ProviderMark } from '@/components/wearables/ProviderMark'
import { PrefsForm } from '@/components/wearables/PrefsForm'
import { SyncButton } from '@/components/wearables/SyncButton'
import { DisconnectForm, DeleteDataButton } from '@/components/wearables/DisconnectForm'

export const dynamic = 'force-dynamic'

const PURPOSE: Record<string, string> = { connect: 'Connected', import: 'Import', share_with_coach: 'Coach can see', disconnect: 'Disconnected', delete_data: 'Deleted data' }

export default async function ManageDevice({ params }: { params: Promise<{ ws: string; provider: string }> }) {
  const { ws, provider } = await params
  if (!isProvider(provider)) notFound()
  const { supabase, client } = await loadMyClient(ws)
  const [conns, prefs, consents, runs] = await Promise.all([
    loadConnections(supabase, ws, client.id), loadPrefs(supabase, ws, client.id),
    supabase.from('wearable_consents').select('id, provider, purpose, metric_key, granted, recorded_at').eq('client_id', client.id).order('id', { ascending: false }).limit(30),
    supabase.from('wearable_sync_runs').select('id, trigger, started_at, outcome, written, error_code, connection_id').eq('client_id', client.id).order('id', { ascending: false }).limit(10),
  ])
  const p = PROVIDER[provider]
  const c = conns.find((x) => x.provider === provider)
  if (!c) notFound()
  const live = new Set(conns.map((x) => x.provider))
  const rows = p.metrics.map((m) => {
    const pr = prefs.find((x) => x.metric_key === m)
    const sources = [...live].filter((k) => PROVIDER[k].metrics.includes(m)) as ProviderKey[]
    return { metric: m as MetricKey, import: !!pr?.import_on, share: !!pr?.share_on, preferred: pr?.preferred_provider ?? null, sources }
  })
  const st = statusLabel[c.status] ?? statusLabel.active!
  return (
    <>
      <PageHeader title={p.label} crumbs={[{ href: `/c/${ws}/devices`, label: 'Connected devices' }]} sub={<><span className={`sbadge ${st.tone}`}>{st.label}</span> Last successful sync {ago(c.last_success_at)}.</>} />
      {c.is_demo ? <p className="demoband" role="note"><span className="demotag">Demo</span> A demonstration connection with invented readings. It never contacts {p.maker}.</p> : null}
      <section className="card">
        <div className="devtop"><ProviderMark provider={provider} /><div><h2 style={{ margin: 0 }}>Permissions</h2><p className="small muted">Import: CoachMetric keeps it. Coach can see: your coach sees it too. Turning import off also stops sharing.</p></div></div>
        {client.archived_at ? <p>Settings are paused for your account.</p> : <PrefsForm ws={ws} rows={rows} />}
        {!c.is_demo && p.delivery === 'web_oauth' && ['active', 'sync_failed'].includes(c.status) ? <div className="devacts"><SyncButton ws={ws} connection={c.id} /></div> : null}
        {['expired', 'reconnect_required', 'permission_required'].includes(c.status) ? <p><Link className="btn" href={`/c/${ws}/devices/connect?provider=${provider}&step=2`}>Reconnect {p.label}</Link></p> : null}
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Disconnect</h2>
        <p className="small muted">CoachMetric asks {p.maker} to end access and destroys its keys straight away.</p>
        <DisconnectForm ws={ws} connection={c.id} label={p.label} back={`/c/${ws}/devices`} />
        <p style={{ marginTop: 12 }}><DeleteDataButton ws={ws} provider={provider} label={`Delete data imported from ${p.label}`} /></p>
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>History</h2>
        <h3 className="small muted" style={{ margin: '0 0 6px' }}>Recent syncs</h3>
        <ul className="wizlist small">{(runs.data ?? []).filter((r) => r.connection_id === c.id).map((r) => <li key={r.id}>{new Date(r.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: {r.outcome === 'ok' ? `${r.written} new or updated` : r.outcome === 'running' ? 'in progress' : 'didn’t finish'} ({r.trigger})</li>)}</ul>
        <h3 className="small muted" style={{ margin: '12px 0 6px' }}>Your choices over time</h3>
        <ul className="wizlist small">{(consents.data ?? []).map((k) => <li key={k.id}>{new Date(k.recorded_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}: {PURPOSE[k.purpose] ?? k.purpose}{k.metric_key && k.metric_key in METRIC ? ` · ${METRIC[k.metric_key as MetricKey].label}` : ''} {k.granted ? 'on' : 'off'}</li>)}</ul>
      </section>
    </>
  )
}
