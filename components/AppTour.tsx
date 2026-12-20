'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

// "Take the tour": real CoachMetric screens, one stop at a time. The screenshots come from the app itself,
// filled with invented clients (supabase/demo/demo-seed.sql on a local test database). Only built features.
type Stop = { key: string; label: string; where: string; caption: string; phone?: [string, string] }
const STOPS: Stop[] = [
  { key: 'today', label: 'Your day', where: 'Today', caption: 'Open the app and the day is already sorted: who needs a reply, who has gone quiet and which sessions are coming up.' },
  { key: 'checkins', label: 'Check-ins', where: 'Check-ins', caption: 'One queue for the week. Overdue, waiting and half-written replies each get their own status, so nothing slips.' },
  { key: 'review', label: 'Reviewing a week', where: 'Check-ins / Review', caption: 'Their numbers and answers on the left, your reply on the right. Tick a saved message or write your own, then jump to the next client.' },
  { key: 'progress', label: 'Client progress', where: 'Clients / Progress', caption: 'Steps, sleep, weight, energy and hunger over weeks or months. Days they did not log are left out, never counted as zero.' },
  { key: 'programme', label: 'Programmes', where: 'Programmes', caption: 'Sets, rep ranges, load, rest, effort and a note for each exercise, plus swaps they can pick when kit is busy.' },
  { key: 'calendar', label: 'Calendar', where: 'Calendar', caption: 'Every planned session across your roster on one week. Done and missed are marked as clients log.' },
  { key: 'wearables', label: 'Wearable data', where: 'Wearable insights', caption: 'Sleep, steps and recovery that clients choose to share from their device, with a gentle prompt when something changes.' },
  { key: 'messages', label: 'Messages', where: 'Messages', caption: 'Quick questions between check-ins, turned on client by client, with your hours shown so nobody expects a 2am reply.' },
  { key: 'client', label: 'Their app', where: 'Client app', caption: 'What your clients see on their phone: your brand, a quick daily log, today’s session and your latest feedback.', phone: ['client-today', 'client-train'] },
]
const DWELL = 6500

export function AppTour() {
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [seen, setSeen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLOListElement>(null)

  // Play only while the tour is on screen, and never for people who prefer less motion.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false)
    const el = root.current
    if (!el || !('IntersectionObserver' in window)) { setSeen(true); return }
    const io = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting), { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const running = playing && seen
  useEffect(() => {
    if (!running) return
    const t = setTimeout(() => setAt((a) => (a + 1) % STOPS.length), DWELL)
    return () => clearTimeout(t)
  }, [at, running])
  // On narrow screens the stops scroll sideways: keep the current one in view without moving the page.
  useEffect(() => {
    const r = rail.current, b = r?.querySelectorAll('button')[at]
    if (!r || !b || r.scrollWidth <= r.clientWidth) return
    r.scrollTo({ left: b.offsetLeft - (r.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' })
  }, [at])

  const stop = STOPS[at]!
  const pick = (i: number) => { setAt(i); setPlaying(false) }
  const onKey = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const n = (at + d + STOPS.length) % STOPS.length
    pick(n)
    rail.current?.querySelectorAll('button')[n]?.focus()
  }

  return (
    <div className={`tour${running ? ' playing' : ''}`} ref={root}>
      <div className="tourside">
        <ol className="tourrail" ref={rail} aria-label="Stops on the tour" onKeyDown={onKey}>
          {STOPS.map((s, i) => (
            <li key={s.key}>
              <button type="button" aria-current={i === at ? 'step' : undefined} tabIndex={i === at ? 0 : -1} onClick={() => pick(i)}>
                <span className="tdot" aria-hidden="true" />
                {s.label}
                {i === at && running ? <span className="tbar" key={at} style={{ animationDuration: `${DWELL}ms` }} aria-hidden="true" /> : null}
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="tourplay" onClick={() => setPlaying((p) => !p)} aria-pressed={!playing}>
          <Icon name={playing ? 'pause' : 'chevron'} size={16} /> {playing ? 'Pause the tour' : 'Play the tour'}
        </button>
      </div>

      <figure className="tourstage">
        <div className="tourframe">
          <div className="tourbar" aria-hidden="true"><i /><i /><i /><span className="tourwhere">{stop.where}</span></div>
          <div className="tourview">
            {STOPS.map((s, i) => (
              <div key={s.key} className={`tourshot${s.phone ? ' phones' : ''}${i === at ? ' on' : ''}`} aria-hidden={i === at ? undefined : true}>
                {s.phone ? s.phone.map((p, j) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={p} className={`tourphone p${j}`} src={`/photos/tour/${p}-780.webp`} srcSet={`/photos/tour/${p}-390.webp 390w, /photos/tour/${p}-780.webp 780w`}
                    sizes="(min-width: 1000px) 240px, 34vw" width={780} height={1688} loading="lazy" decoding="async"
                    alt={j === 0 ? 'Client app home screen with the daily log and a note that the coach sent feedback (example data)' : 'Client app training screen with this week’s sessions and the next exercise (example data)'} />
                )) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/photos/tour/${s.key}-1600.webp`} srcSet={`/photos/tour/${s.key}-960.webp 960w, /photos/tour/${s.key}-1600.webp 1600w`}
                    sizes="(min-width: 1240px) 880px, (min-width: 1000px) 70vw, 100vw" width={1600} height={1000} loading={i === 0 ? 'eager' : 'lazy'} decoding="async"
                    alt={`CoachMetric ${s.where} screen (example data)`} />
                )}
              </div>
            ))}
          </div>
        </div>
        <figcaption aria-live="polite">
          <span className="vh">{`Stop ${at + 1} of ${STOPS.length}: ${stop.label}. `}</span>{stop.caption}
        </figcaption>
      </figure>
    </div>
  )
}
