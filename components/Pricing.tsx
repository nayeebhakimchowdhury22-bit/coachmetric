'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from './Icon'
import { PLANS } from './pricing-plans'
import { CONTACT } from '@/lib/legal'
import { MAX_CLIENTS, clientsLabel, costPerClient, fitFor, valueLine } from '@/lib/pricing'

const join = (plan: string) => `/start?plan=${plan}`
const mail = (plan: string, clients: string) => `mailto:${CONTACT}?subject=${encodeURIComponent(`CoachMetric ${plan} plan`)}&body=${encodeURIComponent(`Name:\nBusiness name:\nRoughly how many clients: ${clients}\n`)}`

// Counts up to the price the first time the card is seen (or straight away with reduced motion).
function Price({ value, go }: { value: number; go: boolean }) {
  const [shown, setShown] = useState(value)
  const started = useRef(false)
  useEffect(() => {
    if (!go || started.current || value === 0) return
    started.current = true
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0
    const t0 = performance.now(), dur = 900
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / dur)
      setShown(Math.round(value * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    setShown(0)
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [go, value])
  return <>£{shown}</>
}

// Glides from the last cost per client to the new one, always settling on the exact figure.
function Cost({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const last = useRef(value)
  useEffect(() => {
    const from = last.current
    if (from === value) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    const t0 = performance.now(), dur = 240
    const tick = (t: number) => {
      const k = still ? 1 : Math.min(1, Math.max(0, (t - t0) / dur))
      last.current = k < 1 ? from + (value - from) * (1 - Math.pow(1 - k, 3)) : value
      setShown(last.current)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <b>£{shown.toFixed(2)}</b>
}

// Keeps hyphenated words such as check-ins on one line.
const whole = (text: string) => text.replaceAll('-', '-\u2060')

// The first selling point with its client allowance in bold.
function Allowance({ text, allowance }: { text: string; allowance: string }) {
  const [before, after] = text.split(allowance)
  return <>{before}<b>{allowance}</b>{after}</>
}

const PERKS: { icon: IconName; h: string; p: string }[] = [
  { icon: 'grid', h: 'No feature restrictions', p: 'Access the entire platform, whichever plan you choose.' },
  { icon: 'card', h: 'No per-client fees', p: 'Enjoy predictable monthly pricing within your chosen plan.' },
  { icon: 'users', h: 'Free for your clients', p: 'Your clients never pay to access CoachMetric.' },
  { icon: 'chart', h: 'Built to grow with you', p: 'From your first client to your first 150 and beyond.' },
]

export function Pricing() {
  const [n, setN] = useState(25)
  const [seen, setSeen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = root.current
    if (!el || !('IntersectionObserver' in window)) { setSeen(true); return }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setSeen(true); io.disconnect() } }, { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const plan = fitFor(n)
  const label = clientsLabel(n)
  const [count, noun] = label.split(' ')
  const cost = costPerClient(n)
  const line = valueLine(n)
  const [lineStart, lineEnd] = cost === null ? [line, ''] : line.split(`£${cost.toFixed(2)}`)

  return (
    <div className={`pricing${seen ? ' seen' : ''}`} ref={root}>
      <div className="pslider">
        <label htmlFor="clients-n">How many clients do you coach?</label>
        <div className="psrow">
          <input id="clients-n" type="range" min={0} max={MAX_CLIENTS} value={n} onChange={(e) => setN(Number(e.target.value))}
            aria-valuetext={`${label}: ${plan.name} plan`} style={{ '--p': `${(n / MAX_CLIENTS) * 100}%` } as React.CSSProperties} />
          <output htmlFor="clients-n" className="psn"><b>{count}</b> {noun}</output>
        </div>
        <div className="psfit" aria-live="polite">
          <p><span key={plan.key} className="psfitin"><b>{plan.name}</b> fits{plan.price === 0 ? ', and it’s free.' : plan.price ? ` at £${plan.price} a month.` : '. Let’s talk.'}</span></p>
          <p className="psvalue">
            <span className="sr">{line}</span>
            <span aria-hidden="true">{lineStart}{cost === null ? null : <Cost value={cost} />}{lineEnd}</span>
          </p>
        </div>
      </div>

      <ul className="plans">
        {PLANS.map((p, i) => (
          <li key={p.key} className={`plan2${p === plan ? ' fit' : ''}`} style={{ '--i': i } as React.CSSProperties}>
            {p === plan ? <span className="pfit">Best for {label}</span> : null}
            <h3>{p.name}</h3>
            <p className="pprice">
              {p.price === null ? <b>Let’s talk</b> : p.price === 0 ? <b>Free</b> : <><b><Price value={p.price} go={seen} /></b><span>/month</span></>}
            </p>
            <p className="pblurb">{p.blurb}</p>
            <ul className="pticks">{p.points.map((x, j) => <li key={x}><Icon name="check" size={16} /> <span>{j === 0 ? <Allowance text={x} allowance={p.allowance} /> : whole(x)}</span></li>)}</ul>
            <a className={`btn${p === plan ? '' : ' secondary'}`} href={p.price === null ? mail(p.name, p === plan ? count! : '') : join(p.key)}>{p.cta}</a>
          </li>
        ))}
      </ul>

      <section className="pperks" aria-labelledby="perks-h">
        <h3 id="perks-h">Everything included. From day one.</h3>
        <ul>
          {PERKS.map((x, i) => (
            <li key={x.h} className="pperk">
              <span className="pperkno"><Icon name={x.icon} size={22} /><span aria-hidden="true">0{i + 1}</span></span>
              <h4>{x.h}</h4>
              <p>{x.p}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
