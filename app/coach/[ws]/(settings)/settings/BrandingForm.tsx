'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { saveBranding, type BrandPatch } from '@/app/actions/settings'
import { brandTheme, normHex, ratioText, type BrandTheme, type Check } from '@/lib/app/brand'
import { inviteModel } from '@/lib/email/invite-model'

type Brand = { brand_color: string; dark_accent: string | null; brand_on_dashboard: boolean; invite_theme: 'brand' | 'plain'; invite_reply_to: boolean }
type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; at: string } | { kind: 'failed'; error: string } | { kind: 'conflict'; error: string }

const PRESETS = ['#047857', '#1e3a8a', '#7c3aed', '#be123c', '#c2410c', '#0f766e', '#111827']

// Branding saves itself a moment after each change. Changes made while a save is running are kept
// and sent next; a failed save keeps them too, so Retry sends everything that hasn't been saved.
export function BrandingForm({ ws, initial, revision, business, replyAddress, logo = null }: {
  ws: string; initial: Brand; revision: number; business: string; replyAddress: string | null; logo?: string | null
}) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [brandText, setBrandText] = useState(initial.brand_color)
  const [darkText, setDarkText] = useState(initial.dark_accent ?? '')
  const rev = useRef(revision)
  const pending = useRef<BrandPatch>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const busy = useRef(false)

  async function flush(): Promise<void> {
    clearTimeout(timer.current)
    if (busy.current || !Object.keys(pending.current).length) return
    const patch = pending.current
    pending.current = {}
    busy.current = true
    setStatus({ kind: 'saving' })
    const r = await saveBranding(ws, patch, rev.current)
      .catch(() => ({ ok: false as const, error: 'Could not reach the server. Check your connection.', conflict: false }))
    busy.current = false
    if (r.ok) {
      rev.current = r.revision
      if (Object.keys(pending.current).length) return flush()
      setStatus({ kind: 'saved', at: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) })
      router.refresh()
    } else {
      pending.current = { ...patch, ...pending.current }
      setStatus(r.conflict ? { kind: 'conflict', error: r.error } : { kind: 'failed', error: r.error })
    }
  }

  function change(p: BrandPatch) {
    setV((x) => ({ ...x, ...p }))
    pending.current = { ...pending.current, ...p }
    if (status.kind === 'conflict') return
    // Shown straight away, so "saved" never sits next to a change that hasn't gone yet.
    setStatus({ kind: 'saving' })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 600)
  }

  // Warn before leaving with changes that haven't saved.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (Object.keys(pending.current).length || busy.current) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => { window.removeEventListener('beforeunload', warn); clearTimeout(timer.current) }
  }, [])

  const theme = brandTheme(v.brand_color, v.dark_accent)
  const brandOk = normHex(brandText) !== null
  const darkOk = v.dark_accent === null || normHex(darkText) !== null
  const checks: Check[] = [...theme.light.checks, ...theme.dark.checks]
  const model = inviteModel({ business, theme: v.invite_theme, brand: v.brand_color, replyTo: v.invite_reply_to, logo })

  return (
    <div className="brandform">
      <p role="status" aria-live="polite" className={`savestate ${status.kind}`}>
        {status.kind === 'saving' ? 'Saving…'
          : status.kind === 'saved' ? `All changes saved at ${status.at}.`
          : status.kind === 'failed' ? <>Not saved: {status.error} <button type="button" className="link" onClick={() => void flush()}>Retry</button></>
          : status.kind === 'conflict' ? <>Not saved: {status.error} <button type="button" className="link" onClick={() => window.location.reload()}>Reload</button></>
          : 'Changes here save automatically.'}
      </p>

      <fieldset>
        <legend>Brand colour</legend>
        <div className="row tight swatches">
          {PRESETS.map((c) => (
            <button key={c} type="button" className="swatch" style={{ background: c }} aria-pressed={v.brand_color === c}
              aria-label={`Use ${c}`} onClick={() => { setBrandText(c); change({ brand_color: c }) }} />
          ))}
        </div>
        <div className="row tight">
          <input type="color" aria-label="Pick a brand colour" value={v.brand_color} className="colorpick"
            onChange={(e) => { setBrandText(e.target.value); change({ brand_color: e.target.value }) }} />
          <input id="b-hex" className="hexin" value={brandText} maxLength={7} spellCheck={false} aria-label="Brand colour as hex"
            aria-invalid={!brandOk} aria-describedby="b-hex-err"
            onChange={(e) => { setBrandText(e.target.value); const h = normHex(e.target.value); if (h) change({ brand_color: h }) }} />
        </div>
        <p id="b-hex-err" className={brandOk ? 'small muted' : 'error small'}>{brandOk ? 'Buttons, links and your clients’ Home banner use this colour.' : 'Use a hex colour such as #1e3a8a.'}</p>

        <label className="check">
          <input type="checkbox" checked={v.dark_accent !== null} onChange={(e) => {
            const d = e.target.checked ? theme.dark.link : null
            setDarkText(d ?? ''); change({ dark_accent: d })
          }} />
          <span>Choose my own accent for dark mode<br /><span className="small muted">Otherwise CoachMetric lightens your brand colour so it reads on a dark screen.</span></span>
        </label>
        {v.dark_accent !== null ? (
          <div className="row tight">
            <input type="color" aria-label="Pick a dark-mode accent" value={v.dark_accent} className="colorpick"
              onChange={(e) => { setDarkText(e.target.value); change({ dark_accent: e.target.value }) }} />
            <input className="hexin" value={darkText} maxLength={7} spellCheck={false} aria-label="Dark-mode accent as hex" aria-invalid={!darkOk}
              onChange={(e) => { setDarkText(e.target.value); const h = normHex(e.target.value); if (h) change({ dark_accent: h }) }} />
            {!darkOk ? <span className="error small">Use a hex colour such as #93c5fd.</span> : null}
          </div>
        ) : null}

        <label className="check">
          <input type="checkbox" checked={v.brand_on_dashboard} onChange={(e) => change({ brand_on_dashboard: e.target.checked })} />
          <span>Use my brand on my own dashboard too<br /><span className="small muted">Your clients always see it. This changes your coach screens as well.</span></span>
        </label>
      </fieldset>

      <h3>Readability</h3>
      <p className="small muted">Normal text needs a contrast of at least 4.5:1. Where your colour falls short, CoachMetric uses the nearest shade that reads well, shown here.</p>
      <table className="contrast">
        <thead><tr><th scope="col">Where</th><th scope="col">Your colour</th><th scope="col">Result</th></tr></thead>
        <tbody>
          {checks.map((c) => (
            <tr key={c.label}>
              <th scope="row">{c.label}</th>
              <td className="nowrap">{ratioText(c.ratio)}</td>
              <td>{c.ok
                ? <span className="pill">Passes</span>
                : <span><span className="pill warn">Below 4.5:1</span> uses <span className="chip" style={{ background: c.used }} aria-hidden="true" /> {c.used} ({ratioText(c.usedRatio)})</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Client app preview</h3>
      <div className="pvgrid">
        <BrandPreview mode="light" theme={theme} business={business} logo={logo} />
        <BrandPreview mode="dark" theme={theme} business={business} logo={logo} />
      </div>

      <h3>Invitation email</h3>
      <fieldset>
        <legend className="small">Email style</legend>
        <label className="check"><input type="radio" name="theme" checked={v.invite_theme === 'brand'} onChange={() => change({ invite_theme: 'brand' })} /> Your brand colour and business name at the top</label>
        <label className="check"><input type="radio" name="theme" checked={v.invite_theme === 'plain'} onChange={() => change({ invite_theme: 'plain' })} /> Plain CoachMetric style</label>
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={v.invite_reply_to} onChange={(e) => change({ invite_reply_to: e.target.checked })} />
        <span>Let clients reply to invitation emails<br /><span className="small muted">
          {replyAddress ? <>Replies go to your sign-in address, {replyAddress}, which clients will then see. </> : null}
          Off by default, so your address stays private.</span></span>
      </label>
      <InvitePreview model={model} replyAddress={v.invite_reply_to ? replyAddress : null} />
    </div>
  )
}

// Each preview gets its mode's own colours: light-dark() in the page tokens follows the coach's theme, not the figure.
function BrandPreview({ mode, theme, business, logo }: { mode: 'light' | 'dark'; theme: BrandTheme; business: string; logo: string | null }) {
  const c = theme[mode]
  const style = { ...theme.css, '--em': c.link, '--onem': c.onLink, '--btn': c.button, '--onbtn': c.onButton } as React.CSSProperties
  return (
    <figure className={`bpv ${mode === 'dark' ? 'dk' : 'lt'}`} style={style} aria-label={`${mode === 'light' ? 'Light' : 'Dark'} mode preview`}>
      <div className="bpv-side" aria-hidden="true">
        <div className="bpv-ws">{logo ? <img className="bpv-logo" src={logo} alt="" /> : <span className="bpv-mark">{business.slice(0, 1).toUpperCase()}</span>}<strong>{business}</strong></div>
        <span className="bpv-nav on">Today</span><span className="bpv-nav">Train</span><span className="bpv-nav">Check-in</span>
      </div>
      <div className="bpv-main" aria-hidden="true">
        <div className="bpv-hero"><span>Good morning, Alex</span><span className="bpv-lightbtn">Start workout</span></div>
        <div className="bpv-card"><span>Next session: <span className="bpv-link">Upper A</span></span><span className="bpv-btn">Log today</span></div>
      </div>
      <figcaption className="small">{mode === 'light' ? 'Light mode' : 'Dark mode'}</figcaption>
    </figure>
  )
}

function InvitePreview({ model, replyAddress }: { model: ReturnType<typeof inviteModel>; replyAddress: string | null }) {
  return (
    <figure className="mailpv" aria-label="Invitation email preview">
      <dl className="mailhead small">
        <dt>Subject</dt><dd>{model.subject}</dd>
        <dt>Reply-to</dt><dd>{replyAddress ?? 'None (replies are not delivered)'}</dd>
      </dl>
      <div className="mailbody">
        {model.header && model.logo
          ? <div className="mailband logo" style={{ borderBottomColor: model.header.bg }}><img src={model.logo} alt={model.name} /></div>
          : model.header ? <div className="mailband" style={{ background: model.header.bg, color: model.header.ink }}>{model.name}</div> : null}
        <div className="mailtext">
          <p>{model.intro}</p>
          <p><span className="mailbtn" style={{ background: model.button.bg, color: model.button.ink }}>{model.button.label}</span></p>
          <p className="small">{model.notes.map((n) => <span key={n}>{n}<br /></span>)}</p>
          {model.replyNote ? <p className="small">{model.replyNote}</p> : null}
        </div>
      </div>
      <figcaption className="small muted">A preview only: nothing is sent from here. Email apps pick their own dark mode, so the email is shown in light.</figcaption>
    </figure>
  )
}
