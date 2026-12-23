'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { Shot, type ShotName } from './Shot'

// A client's week on their phone, in order. An ordinary sideways-scrolling list: swipe it, use the arrow keys when
// it has focus, or the two buttons.
const STEPS: { shot: ShotName; h: string; p: string; alt: string }[] = [
  { shot: 'client-dashboard', h: 'Open the day', p: 'Today’s session and a short log of weight, steps, sleep and energy.', alt: 'Client’s Today page with today’s workout and the daily log' },
  { shot: 'client-workout-log', h: 'Train and log', p: 'Last time’s numbers sit above each set. Tick one off and the rest timer starts.', alt: 'Workout screen with two sets logged and the rest timer running' },
  { shot: 'client-exercise-detail', h: 'See how it’s done', p: 'Animated demonstrations and written technique for exercises in the library.', alt: 'Animated barbell bench press demonstration with the working muscles highlighted' },
  { shot: 'client-muscle-map', h: 'Explore by muscle', p: 'Tap a muscle to find the exercises that train it.', alt: 'Muscle map with the quads selected and matching exercises below' },
  { shot: 'client-nutrition', h: 'Follow the meals', p: 'Your meal plan for the day, with a Yes or No for each one.', alt: 'Meals from the coach with Yes chosen for the first two' },
  { shot: 'client-progress', h: 'Watch the trend', p: 'Daily entries, the seven-day average and the target you agreed.', alt: 'Body weight chart over thirty days' },
  { shot: 'client-checkin', h: 'Check in', p: 'Your weekly questions, mostly taps, sent when they’re ready.', alt: 'Weekly check-in form on a phone' },
  { shot: 'client-coach-feedback', h: 'Read your reply', p: 'Your feedback stays with the week it’s about, so it’s easy to find again.', alt: 'Feedback from the coach under the week of 14 December' },
]

export function ClientJourney() {
  const row = useRef<HTMLOListElement>(null)
  const [end, setEnd] = useState({ start: true, finish: false })
  useEffect(() => {
    const el = row.current
    if (!el) return
    const read = () => setEnd({ start: el.scrollLeft < 8, finish: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 })
    read()
    el.addEventListener('scroll', read, { passive: true }); addEventListener('resize', read)
    return () => { el.removeEventListener('scroll', read); removeEventListener('resize', read) }
  }, [])
  const move = (d: number) => {
    const el = row.current, card = el?.querySelector('li')
    if (el && card) el.scrollBy({ left: d * (card.offsetWidth + 28) * (el.clientWidth > 900 ? 2 : 1), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  return (
    <div className="mk-journey">
      <ol ref={row} tabIndex={0} aria-label="A client’s week in the app, scrolls sideways">
        {STEPS.map((s) => (
          <li key={s.shot}>
            <div className="mk-phone"><Shot name={s.shot} alt={s.alt} sizes="(min-width: 768px) 284px, 74vw" /></div>
            <h3>{s.h}</h3>
            <p>{s.p}</p>
          </li>
        ))}
      </ol>
      <div className="mk-arrows">
        <button type="button" aria-label="Earlier screens" disabled={end.start} onClick={() => move(-1)}><Icon name="arrowLeft" size={20} /></button>
        <button type="button" aria-label="Later screens" disabled={end.finish} onClick={() => move(1)}><Icon name="arrowRight" size={20} /></button>
      </div>
    </div>
  )
}
