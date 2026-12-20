'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Icon } from '../Icon'

// The landing page's product story: one invented coach (Maya) and one invented client (Sam) follow a
// single exercise from the programme editor to the client's phone, into the coach's progress chart
// and back as check-in feedback. Plain scrolling drives it (no scroll hijacking); a Coach / Client
// switch shows the same moment from either side; Pause stops the only moving part (the rest timer),
// and reduced motion gets still frames. Everything is static markup: nothing here reads or writes data.
type Side = 'coach' | 'client'
const STEPS = [
  { k: 'plan', n: '01', h: 'Maya plans the session.', p: 'Back squat, four sets of six at 80 kg, two and a half minutes’ rest. Written once in the programme editor, with her cue beside it.' },
  { k: 'train', n: '02', h: 'Sam trains from his phone.', p: 'The same exercise, the same numbers. He logs a set with one thumb and the rest timer starts on its own.' },
  { k: 'progress', n: '03', h: 'The session becomes progress.', p: 'Four of four sets done. The top set lands as a new point on Maya’s chart, with no spreadsheet in between.' },
  { k: 'review', n: '04', h: 'Feedback closes the loop.', p: 'Sunday’s check-in arrives with the week beside it. Maya picks her reply and Sam reads it on Monday morning.' },
] as const

export function Story() {
  const [step, setStep] = useState(0)
  const [side, setSide] = useState<Side>('coach')
  const [paused, setPaused] = useState(false)
  const refs = useRef<(HTMLElement | null)[]>([])

  useEffect(() => {
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.i))
    }, { rootMargin: '-45% 0px -45% 0px' })
    for (const el of refs.current) if (el) io.observe(el)
    return () => io.disconnect()
  }, [])
  // Step 2 is the client's moment and step 4 the coach's, so the stage follows unless the visitor chose.
  const [chosen, setChosen] = useState(false)
  useEffect(() => { if (!chosen) setSide(step === 1 ? 'client' : 'coach') }, [step, chosen])

  const controls = (
    <div className="stctl">
      <div className="stswitch" role="radiogroup" aria-label="Show the session as">
        {(['coach', 'client'] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={side === s} onClick={() => { setSide(s); setChosen(true) }}>
            {s === 'coach' ? 'Coach' : 'Client'}
          </button>
        ))}
      </div>
      <button type="button" className="stpause" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
        <Icon name={paused ? 'arrowRight' : 'pause'} size={14} /> {paused ? 'Play' : 'Pause'}
      </button>
    </div>
  )

  return (
    <div className={`story${paused ? ' paused' : ''}`} data-side={side} data-step={step}>
      <div className="ststeps">
        {STEPS.map((s, i) => (
          <article key={s.k} ref={(el) => { refs.current[i] = el }} data-i={i} className={i === step ? 'on' : ''} aria-labelledby={`st-${s.k}`}>
            <p className="stn tnum">{s.n}</p>
            <h3 id={`st-${s.k}`}>{s.h}</h3>
            <p>{s.p}</p>
            <div className="stinline"><Scene step={i} side={i === 1 ? 'client' : 'coach'} paused={paused} /></div>
          </article>
        ))}
        <div className="stend">
          <Link className="btn lg" href="/start">Start free <Icon name="chevron" size={18} /></Link>
          <span className="small">Free for up to 5 clients. No card needed.</span>
        </div>
      </div>
      <div className="ststage">
        <div className="ststick">
          {controls}
          <Scene step={step} side={side} paused={paused} />
          <p className="stnote small">Invented people and numbers, shown with CoachMetric’s own screens.</p>
        </div>
      </div>
    </div>
  )
}

const SETS = [{ n: 1, kg: 80, r: 6, done: true }, { n: 2, kg: 80, r: 6, done: true }, { n: 3, kg: 80, r: 6, done: false }, { n: 4, kg: 80, r: 6, done: false }]

function Scene({ step, side, paused }: { step: number; side: Side; paused: boolean }) {
  const label = `${STEPS[step]!.h} Shown on the ${side === 'coach' ? 'coach’s desktop' : 'client’s phone'}.`
  return (
    <figure className={`scene s${step} ${side}`} aria-label={label}>
      <div aria-hidden="true" className="scenein">
        {side === 'coach' ? <Desk step={step} /> : <Phone step={step} paused={paused} />}
      </div>
    </figure>
  )
}

function Desk({ step }: { step: number }) {
  return (
    <div className="desk">
      <div className="deskbar"><i /><i /><i /><span>{['Programmes · Lower A', 'Sam Reid · Live session', 'Sam Reid · Progress', 'Check-in · Week of 8 Dec'][step]}</span></div>
      {step === 0 ? (
        <div className="dk editor">
          <p className="dkh">Lower A <span>3 exercises · about 50 min</span></p>
          {[['Back squat', '4 × 6', '80 kg', '2:30', true], ['Romanian deadlift', '3 × 8', '70 kg', '2:00', false], ['Split squat', '3 × 10', '16 kg', '1:30', false]].map(([n, s, kg, r, on]) => (
            <div key={String(n)} className={`dkrow${on ? ' focus' : ''}`}>
              <span className="dkname">{n}</span><span className="tnum">{s}</span><span className="tnum">{kg}</span><span className="tnum">{r}</span>
            </div>
          ))}
          <p className="dkcue">Cue: brace, sit between the heels, drive the floor away.</p>
        </div>
      ) : step === 1 ? (
        <div className="dk live">
          <p className="dkh">Back squat <span>In progress · now</span></p>
          {SETS.map((s) => <div key={s.n} className={`dkset${s.done ? ' done' : ''}`}><span>Set {s.n}</span><span className="tnum">{s.kg} kg × {s.r}</span><span>{s.done ? <Icon name="check" size={14} /> : '–'}</span></div>)}
        </div>
      ) : step === 2 ? (
        <div className="dk chart">
          <p className="dkh">Back squat, top set <span>Last 8 weeks</span></p>
          <svg viewBox="0 0 320 150" className="dkplot">
            <line x1="0" y1="130" x2="320" y2="130" className="axis" />
            <polyline points="10,110 50,104 90,98 130,99 170,88 210,82 250,76" className="ln" />
            {[[10, 110], [50, 104], [90, 98], [130, 99], [170, 88], [210, 82], [250, 76]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="3.5" className="pt" />)}
            <line x1="250" y1="76" x2="290" y2="62" className="ln new" />
            <circle cx="290" cy="62" r="6" className="pt new" />
          </svg>
          <p className="dkfig"><b className="tnum">80 kg × 6</b> <span>+2.5 kg on four weeks ago</span></p>
        </div>
      ) : (
        <div className="dk review">
          <p className="dkh">Sam’s week <span>6 of 7 days logged · 3 of 3 sessions</span></p>
          <div className="dkans"><span>Energy</span><b>4 / 5</b><span>Sleep</span><b>7 h 40</b><span>Biggest win</span><b>Squat felt fast</b></div>
          <div className="dkreply"><span>Your reply</span><p>Great week. Squats are moving well: we’ll add 2.5 kg next Monday.</p><p>Keep the bedtime routine going, it’s showing.</p>
            <span className="dkbtn">Send to Sam</span></div>
        </div>
      )}
    </div>
  )
}

function Phone({ step, paused }: { step: number; paused: boolean }) {
  return (
    <div className="phone">
      <div className="notch" />
      {step === 0 ? (
        <div className="ph today">
          <p className="phdate">Monday 15 December</p>
          <p className="phh">Lower A</p>
          <p className="phsub">3 exercises · about 50 min</p>
          <span className="phbtn">Start workout</span>
          {['Back squat · 4 × 6 · 80 kg', 'Romanian deadlift · 3 × 8', 'Split squat · 3 × 10'].map((x, i) => <p key={x} className={`phrow${i === 0 ? ' focus' : ''}`}>{x}</p>)}
        </div>
      ) : step === 1 ? (
        <div className="ph logger">
          <p className="phh">Back squat</p>
          <p className="phsub">Cue: brace, sit between the heels.</p>
          {SETS.map((s) => <p key={s.n} className={`phset${s.done ? ' done' : ''}`}><span>{s.n}</span><span className="tnum">{s.kg} kg</span><span className="tnum">× {s.r}</span><i>{s.done ? <Icon name="check" size={12} /> : null}</i></p>)}
          <div className={`rest${paused ? ' paused' : ''}`}>
            <svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" className="trk" /><circle cx="22" cy="22" r="19" className="run" /></svg>
            <span><b className="tnum">2:30</b> rest</span>
          </div>
          <div className="phbar"><span className="tnum">80 kg</span><span className="tnum">6 reps</span><span className="phbtn sm">Log set</span></div>
        </div>
      ) : step === 2 ? (
        <div className="ph done">
          <div className="ring"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" className="trk" /><circle cx="40" cy="40" r="34" className="full" /></svg><b className="tnum">4/4</b></div>
          <p className="phh">Session complete</p>
          <p className="phsub">Back squat top set 80 kg × 6, your best yet.</p>
        </div>
      ) : (
        <div className="ph fb">
          <p className="phdate">Feedback from Maya</p>
          <p className="phmsg">Great week. Squats are moving well: we’ll add 2.5 kg next Monday.</p>
          <p className="phmsg">Keep the bedtime routine going, it’s showing.</p>
          <p className="phsub">This week: 3 sessions planned.</p>
        </div>
      )}
    </div>
  )
}
