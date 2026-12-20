'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

// Pricing on the landing page. Prices and client limits set by the founder on 20 Dec 2026.
// Every plan has every feature; plans differ only by how many active clients they hold.
export const CONTACT = 'hello@coachmetric.app'
type Plan = { key: string; name: string; price: number | null; upTo: number | null; blurb: string; points: string[]; cta: string }
export const PLANS: Plan[] = [
  { key: 'starter', name: 'Starter', price: 0, upTo: 5, blurb: 'Try it properly with your first few clients.', cta: 'Join now',
    points: ['Up to 5 active clients', 'Every feature included', 'Free for as long as you stay at 5'] },
  { key: 'pro', name: 'Pro', price: 25, upTo: 40, blurb: 'For a coaching business that is finding its feet.', cta: 'Join now',
    points: ['Up to 40 active clients', 'Every feature included', 'Room to grow from 6 to 40 clients'] },
  { key: 'elite', name: 'Elite', price: 50, upTo: 150, blurb: 'For a full roster and a busy Monday.', cta: 'Join now',
    points: ['Up to 150 active clients', 'Every feature included', 'Built to stay quick past 100 clients'] },
  { key: 'enterprise', name: 'Enterprise', price: null, upTo: null, blurb: 'Coaching more than 150 people? We will shape a plan around you.', cta: 'Get in touch',
    points: ['More than 150 active clients', 'Every feature included', 'Pricing agreed with you'] },
]
const MAX = 200
const fitFor = (n: number) => PLANS.findIndex((p) => p.upTo === null || n <= p.upTo)
const join = (plan: string) => `/start?plan=${plan}`
const mail = (plan: string) => `mailto:${CONTACT}?subject=${encodeURIComponent(`CoachMetric ${plan} plan`)}&body=${encodeURIComponent('Name:\nBusiness name:\nRoughly how many clients:\n')}`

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
  const fit = fitFor(n)
  const plan = PLANS[fit]!
  const label = n >= MAX ? `${MAX}+` : String(n)
  const perClient = plan.price ? `about ${plan.price / n < 1 ? `${Math.round((plan.price / n) * 100)}p` : `£${(plan.price / n).toFixed(2)}`} a client each month` : null

  return (
    <div className={`pricing${seen ? ' seen' : ''}`} ref={root}>
      <div className="pslider">
        <label htmlFor="clients-n">How many clients do you coach?</label>
        <div className="psrow">
          <input id="clients-n" type="range" min={1} max={MAX} value={n} onChange={(e) => setN(Number(e.target.value))}
            aria-valuetext={`${label} clients: ${plan.name} plan`} style={{ '--p': `${((n - 1) / (MAX - 1)) * 100}%` } as React.CSSProperties} />
          <output htmlFor="clients-n" className="psn"><b>{label}</b> clients</output>
        </div>
        <p className="psfit" aria-live="polite">
          <span key={plan.key} className="psfitin"><b>{plan.name}</b> fits{plan.price === 0 ? ', and it’s free.' : plan.price ? ` at £${plan.price} a month, ${perClient}.` : '. Let’s talk about a plan for you.'}</span>
        </p>
      </div>

      <ul className="plans">
        {PLANS.map((p, i) => (
          <li key={p.key} className={`plan2${i === fit ? ' fit' : ''}`} style={{ '--i': i } as React.CSSProperties} data-spotlight>
            {i === fit ? <span className="pfit">Fits {label} clients</span> : null}
            <h3>{p.name}</h3>
            <p className="pprice">
              {p.price === null ? <b>Let’s talk</b> : p.price === 0 ? <b>Free</b> : <><b><Price value={p.price} go={seen} /></b><span>/month</span></>}
            </p>
            <p className="pblurb">{p.blurb}</p>
            <ul className="pticks">{p.points.map((x) => <li key={x}><Icon name="check" size={16} /> {x}</li>)}</ul>
            <a className={`btn${i === fit ? '' : ' secondary'}`} href={p.price === null ? mail(p.name) : join(p.key)}>{p.cta}</a>
          </li>
        ))}
      </ul>
    </div>
  )
}
