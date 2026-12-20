import Link from 'next/link'
import '@/app/wearables.css'
import { loadMyClient } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { PROVIDERS, METRIC } from '@/lib/wearables/catalogue'
import { availability } from '@/lib/wearables/providers'
import { loadConnections, loadPrefs, statusLabel, ago } from '@/lib/wearables/data'
import { ProviderMark } from '@/components/wearables/ProviderMark'
import { SyncButton } from '@/components/wearables/SyncButton'
import { DeleteDataButton } from '@/components/wearables/DisconnectForm'

export const dynamic = 'force-dynamic'

// Connected devices: one card per provider, in every state, with honest availability.
export default async function Devices({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, client } = await loadMyClient(ws)
  const [conns, prefs] = await Promise.all([loadConnections(supabase, ws, client.id), loadPrefs(supabase, ws, client.id)])
  const archived = !!client.archived_at
  const demo = conns.some((c) => c.is_demo)
  const env = process.env as Record<string, string | undefined>
  return (
    <>
      <PageHeader title="Connected devices" sub="Bring in steps, sleep, recovery and workouts automatically. You choose what is imported and what your coach can see, and you can change it any time." />
      {demo ? <p className="demoband" role="note"><span className="demotag">Demo</span> These connections and readings are invented for a demonstration. Nothing here came from a real device.</p> : null}
      <div className="devgrid">
        {PROVIDERS.map((p) => {
          const c = conns.find((x) => x.provider === p.key)
          const av = availability(p.key, env)
          // Connected but quiet for more than a day and a half: say so, rather than showing old figures as current.
          const stale = c && c.status === 'active' && c.last_success_at && Date.now() - Date.parse(c.last_success_at) > 36 * 3600 * 1000
          const st = c ? (stale ? { label: 'Out of date', tone: 'skip' } : statusLabel[c.status] ?? statusLabel.active!) : null
          const imported = prefs.filter((x) => x.import_on && p.metrics.includes(x.metric_key))
          const shared = imported.filter((x) => x.share_on)
          const needsReconnect = c && ['expired', 'reconnect_required', 'permission_required'].includes(c.status)
          const stateBadge = st ? <span className={`sbadge ${st.tone}`}>{st.label}</span>
            : av === 'available' ? <span className="sbadge reviewed" style={{ opacity: .8 }}>Available</span>
            : av === 'native_app' ? <span className="sbadge draft">Phone app required</span>
            : <span className="sbadge draft">Coming soon</span>
          return (
            <article key={p.key} className={`devcard card${!c && av !== 'available' ? ' off' : ''}`} style={{ ['--pc' as string]: p.colour }} aria-labelledby={`dev-${p.key}`}>
              <div className="devtop">
                <ProviderMark provider={p.key} />
                <div><h3 id={`dev-${p.key}`}>{p.label}{c?.is_demo ? <> <span className="demotag">Demo</span></> : null}</h3><p className="small muted">{c?.device_name ?? p.device}</p></div>
                {stateBadge}
              </div>
              {c ? (
                <dl className="devfacts">
                  <div><dt>Last successful sync</dt><dd>{ago(c.last_success_at)}</dd></div>
                  <div><dt>Importing</dt><dd>{imported.length} of {p.metrics.length}</dd></div>
                  <div><dt>Your coach sees</dt><dd>{shared.length ? `${shared.length} measurement${shared.length === 1 ? '' : 's'}` : 'Nothing'}</dd></div>
                  <div><dt>Connected</dt><dd>{c.connected_at ? new Date(c.connected_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '–'}</dd></div>
                </dl>
              ) : <p className="devnote">{av === 'available' ? `${p.metrics.length} measurements available: ${p.metrics.slice(0, 5).map((m) => METRIC[m].short.toLowerCase()).join(', ')} and more.` : av === 'not_configured' ? 'Not switched on for this workspace yet.' : p.note}</p>}
              {c && imported.length ? <div className="chips" aria-label="Imported measurements">{imported.slice(0, 8).map((x) => <span key={x.metric_key} className={`chip2 on${x.share_on ? ' shared' : ''}`}>{METRIC[x.metric_key].short}</span>)}{imported.length > 8 ? <span className="chip2">+{imported.length - 8}</span> : null}</div> : null}
              {c?.last_error && !needsReconnect ? <p className="devnote" role="status">Last attempt didn’t finish. CoachMetric retries automatically.</p> : null}
              {stale ? <p className="devnote" role="status">No new readings since {ago(c!.last_success_at)}. Open the {p.label} app so it can upload, then sync here. Older readings stay as they are.</p> : null}
              {c?.status === 'permission_required' ? <p className="devnote" role="status">{p.label} stopped sharing some measurements. Reconnect and allow them, or leave it: nothing is filled in without permission.</p> : null}
              {c?.status === 'syncing' ? <p className="devnote" role="status">Bringing in your readings now. This page updates when it finishes.</p> : null}
              <div className="devacts">
                {archived ? null : !c ? (av === 'available' ? <Link className="btn" href={`/c/${ws}/devices/connect?provider=${p.key}&step=2`}>Connect</Link> : null)
                  : needsReconnect ? <Link className="btn" href={`/c/${ws}/devices/connect?provider=${p.key}&step=2`}>Reconnect</Link>
                  : c.status === 'pending' ? <Link className="btn" href={`/c/${ws}/devices/connect?provider=${p.key}&step=2`}>Finish connecting</Link>
                  : !c.is_demo && p.delivery === 'web_oauth' ? <SyncButton ws={ws} connection={c.id} /> : null}
                {c ? <Link className="btn secondary" href={`/c/${ws}/devices/${p.key}`}>Manage permissions</Link> : null}
              </div>
              <details>
                <summary>Troubleshooting</summary>
                <ul>{p.troubleshooting.map((t) => <li key={t}>{t}</li>)}</ul>
              </details>
            </article>
          )
        })}
      </div>
      <section className="setgroup">
        <h2>Your device data</h2>
        <div className="card">
          <p style={{ marginTop: 0 }}>Device data is health information. It is stored encrypted in transit and at rest, only you and (for what you choose) your coach can see it, and it is never sent to AI services. CoachMetric never asks for your location or GPS routes.</p>
          <p className="small muted">You can keep logging by hand at any time: connecting a device is optional, and nothing is filled into your check-in until you confirm it.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a className="btn secondary" href={`/c/${ws}/devices/export`} download>Download my device data</a>
            {!archived ? <DeleteDataButton ws={ws} provider={null} label="Delete all imported device data" /> : null}
          </div>
        </div>
      </section>
    </>
  )
}
