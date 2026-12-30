import Link from 'next/link'
import '@/app/wearables.css'
import { loadMyClient } from '@/lib/app/context'
import { PageHeader } from '@/components/PageHeader'
import { PROVIDER, PROVIDERS, METRIC, SUGGESTED, isProvider, type MetricKey } from '@/lib/wearables/catalogue'
import { availability } from '@/lib/wearables/providers'
import { loadConnections, loadPrefs } from '@/lib/wearables/data'
import { ProviderMark } from '@/components/wearables/ProviderMark'
import { ConnectButton } from '@/components/wearables/ConnectButton'
import { ChoicesForm } from '@/components/wearables/ChoicesForm'
import { SyncStep } from '@/components/wearables/SyncStep'
import { Icon } from '@/components/Icon'

export const dynamic = 'force-dynamic'

const STEPS = ['Choose device', 'What we ask for', 'Sign in', 'Measurements', 'Your coach', 'First import', 'Done']
const ERR: Record<string, string> = {
  denied: 'Access wasn’t given, so nothing was connected. You can try again whenever you like.',
  expired: 'That sign-in took too long or was already used. Start again: it only takes a moment.',
  failed: 'The provider didn’t finish the sign-in. Nothing was saved. Please try again.',
}

// The connection wizard, one step per page so the browser's Back button works and a phone never loses its place.
export default async function Connect({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase, client } = await loadMyClient(ws)
  const env = process.env as Record<string, string | undefined>
  const provider = isProvider(sp.provider) ? sp.provider : null
  const step = provider ? Math.min(Math.max(Number(sp.step) || 2, 2), 7) : 1
  const base = `/c/${ws}/devices/connect`
  const go = (s: number, extra = '') => `${base}?provider=${provider}&step=${s}${extra}`
  const p = provider ? PROVIDER[provider] : null
  const [conns, prefs] = provider && step >= 4 ? await Promise.all([loadConnections(supabase, ws, client.id), loadPrefs(supabase, ws, client.id)]) : [[], []]
  const conn = provider ? conns.find((c) => c.provider === provider) : undefined
  const imported = prefs.filter((x) => x.import_on && p?.metrics.includes(x.metric_key)).map((x) => x.metric_key)
  const shared = prefs.filter((x) => x.share_on && p?.metrics.includes(x.metric_key)).map((x) => x.metric_key)

  let body: React.ReactNode
  if (client.archived_at) body = <p>Your account is paused, so new devices can’t be connected.</p>
  else if (step === 1) {
    body = (<>
      <h2>Which device do you use?</h2>
      <p className="wizlead">Pick one. You can connect more later.</p>
      <div className="wizpick">
        {PROVIDERS.map((x) => {
          const av = availability(x.key, env)
          return (
            <Link key={x.key} className="wizopt" href={`${base}?provider=${x.key}&step=2`} aria-disabled={av !== 'available' ? 'true' : undefined} tabIndex={av !== 'available' ? -1 : undefined}>
              <ProviderMark provider={x.key} />
              <span className="grow"><strong>{x.label}</strong><br /><span className="small muted">{av === 'available' ? x.device : av === 'native_app' ? 'Needs the CoachMetric iPhone app' : 'Not switched on yet'}</span></span>
              <Icon name="chevron" size={18} />
            </Link>
          )
        })}
      </div>
    </>)
  } else if (p && provider && availability(provider, env) !== 'available') {
    body = (<><h2>{p.label} isn’t available yet</h2><p className="wizlead">{p.note || 'It hasn’t been switched on for this workspace yet.'}</p>
      <div className="wizfoot"><Link className="btn secondary" href={`/c/${ws}/devices`}>Back to devices</Link></div></>)
  } else if (p && provider && step === 2) {
    body = (<>
      <ProviderMark provider={provider} size="lg" />
      <h2>Connect {p.label}</h2>
      <p className="wizlead">Here is exactly what happens.</p>
      <ul className="wizlist">
        <li>You sign in on {p.maker}’s own page. CoachMetric never sees your {p.maker} password.</li>
        <li>{p.label} can share up to {p.metrics.length} measurements: {p.metrics.map((m) => METRIC[m].short.toLowerCase()).join(', ')}.</li>
        <li>Next you choose which of those to import, then which of those your coach can see. Anything you don’t choose is never stored.</li>
        <li>CoachMetric never asks for your location, GPS routes or medical records, and never sends device data to AI services.</li>
        <li>You can change your choices, disconnect, download or delete your device data at any time in Connected devices.</li>
      </ul>
      <p className="small muted">Readings are for coaching, not medical advice.</p>
      <div className="wizfoot"><Link className="btn secondary" href={`${base}`}>Back</Link><Link className="btn" href={go(3)}>Continue</Link></div>
    </>)
  } else if (p && provider && step === 3) {
    body = (<>
      <h2>Sign in to {p.label}</h2>
      {sp.error && ERR[sp.error] ? <p className="card notice" role="alert">{ERR[sp.error]}</p> : null}
      <p className="wizlead">You’ll go to {p.maker} to approve access, then come straight back here.</p>
      <div className="wizfoot"><Link className="btn secondary" href={go(2)}>Back</Link><ConnectButton ws={ws} provider={provider} label={`Sign in with ${p.label}`} /></div>
    </>)
  } else if (p && provider && !conn) {
    body = (<><h2>Let’s start again</h2><p className="wizlead">This connection isn’t set up yet.</p><div className="wizfoot"><Link className="btn" href={go(2)}>Start</Link></div></>)
  } else if (p && provider && conn && step === 4) {
    body = (<>
      <h2>What should CoachMetric import?</h2>
      <p className="wizlead">Only these are stored. Suggested ones are ticked; change anything you like.</p>
      <ChoicesForm ws={ws} provider={provider} step={4} metrics={p.metrics} imported={imported}
        initial={imported.length ? imported : p.metrics.filter((m) => SUGGESTED.includes(m))} next={go(5, `&connection=${conn.id}`)} back={`/c/${ws}/devices`} />
    </>)
  } else if (p && provider && conn && step === 5) {
    body = (<>
      <h2>What can your coach see?</h2>
      <p className="wizlead">Choose from what you import. Your coach sees nothing else from {p.label}, and you can stop sharing any time: it takes effect immediately.</p>
      <ChoicesForm ws={ws} provider={provider} step={5} metrics={p.metrics} imported={imported as MetricKey[]} initial={shared as MetricKey[]}
        next={go(6, `&connection=${conn.id}`)} back={go(4, `&connection=${conn.id}`)} />
    </>)
  } else if (p && provider && conn && step === 6) {
    body = (<><h2>First import</h2><SyncStep ws={ws} connection={conn.id} done={go(7, `&connection=${conn.id}`)} /></>)
  } else if (p && provider && conn) {
    const n = Number(sp.n) || 0
    body = (<div className="wizdone">
      <span className="ring" aria-hidden="true" style={{ ['--p' as string]: 100 }}><i /></span>
      <ProviderMark provider={provider} size="lg" />
      <h2>{p.label} is connected</h2>
      <p className="wizlead">{n ? `${n} readings imported from the last 30 days.` : 'New readings will appear as soon as ' + p.label + ' has them.'} Importing {imported.length} measurements; your coach can see {shared.length ? shared.length : 'none of them'}.</p>
      <div className="wizfoot" style={{ justifyContent: 'center' }}><Link className="btn" href={`/c/${ws}#daily`}>Go to today’s check-in</Link><Link className="btn secondary" href={`/c/${ws}/devices`}>Connected devices</Link></div>
    </div>)
  }

  return (
    <div className="wiz">
      <PageHeader title="Connect a device" crumbs={[{ href: `/c/${ws}/devices`, label: 'Connected devices' }]} />
      <ol className="wizsteps" aria-label={`Step ${step} of 7: ${STEPS[step - 1]}`}>
        {STEPS.map((s, i) => <li key={s} className={i + 1 < step ? 'done' : i + 1 === step ? 'now' : undefined} aria-current={i + 1 === step ? 'step' : undefined}><span className="sr">{s}</span></li>)}
      </ol>
      <section className="card wizcard">
        <p className="eyebrow small">Step {step} of 7 · {STEPS[step - 1]}</p>
        {body}
      </section>
    </div>
  )
}
