'use client'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

// "The weekly loop": an animated example of how a week moves between client and coach.
// Invented example content. Every step shown is something CoachMetric does today.
const STEPS = [
  { key: 'log', who: 'Client', title: 'They log their week', text: 'Steps, sleep, energy and workouts, in a few taps a day.' },
  { key: 'send', who: 'Client', title: 'The check-in lands', text: 'A short weekly check-in with tap-to-answer questions. No essays to read.' },
  { key: 'review', who: 'You', title: 'You see the whole week', text: 'Averages, days logged and sessions done, side by side with their answers.' },
  { key: 'reply', who: 'You', title: 'Your feedback goes out', text: 'Pick from your own feedback templates. They get it on their phone straight away.' },
] as const

const DAYS = [
  { d: 'Mon', steps: '8,412', sleep: '7.5h', e: 4, gym: true },
  { d: 'Tue', steps: '10,208', sleep: '7h', e: 4, gym: false },
  { d: 'Wed', steps: '6,950', sleep: '6.5h', e: 3, gym: true },
  { d: 'Thu', steps: '9,731', sleep: '8h', e: 5, gym: false },
  { d: 'Fri', steps: '7,604', sleep: '7h', e: 4, gym: true },
]
const ANSWERS = [['Energy this week', 'Good'], ['Sleep', 'Mostly good'], ['Training', 'All sessions'], ['Hunger', 'Manageable']]
const TEMPLATES = ['Great consistency this week', 'Keep steps above 8,000', 'Add one rep on main lifts']
const DWELL = 4200

export function WeekLoop() {
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [reduced, setReduced] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReduced(mq.matches)
    if (mq.matches) setPlaying(false)
  }, [])
  useEffect(() => {
    if (!playing) return
    timer.current = setTimeout(() => setAt((a) => (a + 1) % STEPS.length), DWELL)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [at, playing])

  const step = STEPS[at]!
  const toCoach = step.key === 'send'
  const toClient = step.key === 'reply'

  return (
    <div className={`loop s-${step.key}${playing ? ' playing' : ''}`}>
      <ol className="looprail" aria-label="Steps in the weekly loop">
        {STEPS.map((s, i) => (
          <li key={s.key}>
            <button type="button" aria-current={i === at ? 'step' : undefined} onClick={() => { setAt(i); setPlaying(false) }}>
              <span className="lnum">{i + 1}</span>
              <span className="ltext"><small>{s.who}</small><strong>{s.title}</strong><span>{s.text}</span></span>
              {i === at && playing ? <span className="lbar" key={`${at}`} style={{ animationDuration: `${DWELL}ms` }} /> : null}
            </button>
          </li>
        ))}
        <li className="loopctl">
          <button type="button" className="link" onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause the loop' : 'Play the loop'}
          </button>
        </li>
      </ol>
      <p className="loopcap" aria-hidden="true"><small>{step.who}</small> {step.text}</p>

      <div className="loopstage" aria-live="polite">
        <p className="vh">{`Step ${at + 1} of ${STEPS.length}: ${step.title}`}</p>
        <span className="tag looptag" aria-hidden="true">Example</span>
        <div className="phone" aria-hidden="true">
          <div className="notch" />
          <div className="pscreen">
            <div className="pbar"><span>9:41</span><span className="pdots"><i /><i /><i /></span></div>
            <div className="pview v-log">
              <p className="ptitle">This week</p>
              {DAYS.map((d, i) => (
                <div className="dayrow" key={d.d} style={{ animationDelay: `${i * 0.35}s` }}>
                  <b>{d.d}</b>
                  <span className="mchip"><Icon name="activity" size={12} />{d.steps}</span>
                  <span className="mchip"><Icon name="moon" size={12} />{d.sleep}</span>
                  {d.gym ? <span className="mchip gym"><Icon name="dumbbell" size={12} /></span> : <span />}
                </div>
              ))}
            </div>
            <div className="pview v-send">
              <p className="ptitle">Weekly check-in</p>
              {ANSWERS.map(([q, a], i) => (
                <div className="qa" key={q} style={{ animationDelay: `${i * 0.3}s` }}><small>{q}</small><span className="ans">{a}</span></div>
              ))}
              <div className="sentpill"><Icon name="check" size={14} /> Sent to your coach</div>
            </div>
            <div className="pview v-review">
              <p className="ptitle">This week</p>
              <div className="ring5"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" /><circle cx="22" cy="22" r="18" pathLength={100} /></svg><span><b>6/7</b><small>days logged</small></span></div>
              <p className="pnote">Waiting for your coach…</p>
            </div>
            <div className="pview v-reply">
              <div className="push"><span className="pico"><Icon name="check" size={14} /></span><span><b>Your coach sent feedback</b><small>Tap to read it</small></span></div>
              <p className="ptitle">Feedback</p>
              {TEMPLATES.map((t, i) => <div className="fb" key={t} style={{ animationDelay: `${0.6 + i * 0.25}s` }}>{t}</div>)}
            </div>
          </div>
        </div>

        <div className={`wire${toCoach ? ' out' : toClient ? ' back' : ''}`} aria-hidden="true">
          <svg viewBox="0 0 120 20" preserveAspectRatio="none"><line x1="0" y1="10" x2="120" y2="10" /></svg>
          <span className="packet"><Icon name={toClient ? 'check' : 'mail'} size={14} /></span>
        </div>

        <div className="coachcard" aria-hidden="true">
          <div className="cchead">
            <span className="avatar">A</span>
            <span><b>Alex Rivera</b><small>Week of 7 Dec</small></span>
            <span className={`ccstate${step.key === 'log' ? '' : ' on'}`}>{step.key === 'log' ? 'Logging…' : step.key === 'reply' ? 'Feedback sent' : 'New check-in'}</span>
          </div>
          <div className="ccgrid">
            <div><small>Avg steps</small><b>8,581</b></div>
            <div><small>Avg sleep</small><b>7.2h</b></div>
            <div><small>Sessions</small><b>3/3</b></div>
          </div>
          <div className="ccbars">{[62, 78, 48, 70, 58, 84, 40].map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${i * 0.06}s` }} />)}</div>
          <div className="cctemplates">
            {TEMPLATES.map((t) => <span key={t} className="tchip">{t}</span>)}
          </div>
          <div className="ccsend"><span className="btn small">Send feedback</span></div>
        </div>
      </div>
    </div>
  )
}
