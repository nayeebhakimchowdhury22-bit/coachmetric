'use client'
import { useEffect, useState } from 'react'
import { Shot, type ShotName } from './Shot'
import { Enlarge } from './Enlarge'
import { Tabs } from './Tabs'

// The hero's product view: one check-in, followed from the coach's morning to the reply on the client's phone.
// Every picture is a real screen. The visitor moves it on; nothing plays by itself.
const MOMENTS: { key: string; tab: string; text: string; coach: ShotName; pocket: ShotName; client: ShotName; coachAlt: string; clientAlt: string }[] = [
  { key: 'morning', tab: 'The day starts', coach: 'coach-dashboard', pocket: 'pocket-dashboard', client: 'client-dashboard',
    text: 'Jordan opens Today and sees whose check-ins are waiting. Uma opens hers: Upper B at six o’clock and a short daily log.',
    coachAlt: 'Coach’s Today page: key figures, the clients who need attention and the sessions planned for the week', clientAlt: 'Client’s Today page on a phone: today’s workout and the daily log' },
  { key: 'checkin', tab: 'Uma checks in', coach: 'coach-checkin-review', pocket: 'pocket-checkin-review', client: 'client-checkin',
    text: 'Uma taps through her weekly questions. On Jordan’s side the answers arrive beside her training, meals and weight, with the changes picked out.',
    coachAlt: 'Coach’s check-in review: a week of figures, what changed since last week and the reply panel', clientAlt: 'Weekly check-in questions on the client’s phone' },
  { key: 'reply', tab: 'Jordan replies', coach: 'coach-reply', pocket: 'pocket-messaging', client: 'client-coach-feedback',
    text: 'Jordan picks two saved lines and adds a personal note. Uma reads it in the app, under the week it belongs to.',
    coachAlt: 'Coach writing a reply to a check-in, with two saved messages selected', clientAlt: 'The coach’s feedback on the client’s phone' },
]

export function HeroStage() {
  const [at, setAt] = useState(0)
  const [seen, setSeen] = useState([0]) // later moments load their pictures when first chosen
  // On a phone the two screens are a strip to swipe, so it takes keyboard focus there (arrow keys scroll it).
  const [strip, setStrip] = useState(false)
  useEffect(() => {
    const m = matchMedia('(max-width: 767px)'), read = () => setStrip(m.matches)
    read(); m.addEventListener('change', read)
    return () => m.removeEventListener('change', read)
  }, [])
  const pick = (i: number) => { setAt(i); setSeen((s) => (s.includes(i) ? s : [...s, i])) }
  return (
    <div className="mk-stage">
      <div className="mk-moments">
        <Tabs id="hero" className="mk-steps" label="Follow one check-in" at={at} onPick={pick} items={MOMENTS.map((m, i) => ({ key: m.key, label: <><span className="mk-stepn" aria-hidden="true">{i + 1}</span>{m.tab}</> }))} />
      </div>
      {MOMENTS.map((m, i) => (
        <div key={m.key} role="tabpanel" id={`hero-p-${m.key}`} aria-labelledby={`hero-t-${m.key}`} hidden={i !== at} className="mk-moment">
          {seen.includes(i) ? (
            <>
              <div className="mk-pair" {...(strip ? { tabIndex: 0, role: 'group', 'aria-label': 'Coach’s and client’s screens, scrolls sideways' } : {})}>
                <figure className="mk-desk"><Shot name={m.coach} narrow={m.pocket} narrowSizes="290px" sizes="(min-width: 1360px) 1120px, 84vw" eager={i === 0} alt={m.coachAlt} /><figcaption>Coach</figcaption></figure>
                <figure className="mk-hand"><Shot name={m.client} sizes="(min-width: 1024px) 290px, (min-width: 768px) 24vw, 290px" eager={i === 0} alt={m.clientAlt} /><figcaption>Client</figcaption></figure>
              </div>
              <div className="mk-stagefoot"><p>{m.text}</p><Enlarge name={m.coach} alt={m.coachAlt} /></div>
            </>
          ) : null}
        </div>
      ))}
    </div>
  )
}
