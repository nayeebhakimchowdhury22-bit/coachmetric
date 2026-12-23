'use client'
import { useEffect, useState } from 'react'
import { Shot, markOf } from './Shot'
import { Enlarge } from './Enlarge'
import { Tabs } from './Tabs'
import { TOUR_STOPS as STOPS } from './tour-stops'

// The product tour: choose an area, see the real screen.
export function ProductTour() {
  const [at, setAt] = useState(0)
  // Links such as #tour-progress (the Product menu) open the tour on that area.
  useEffect(() => {
    const read = () => {
      const i = STOPS.findIndex((s) => location.hash === `#tour-${s.key}`)
      if (i < 0) return
      setAt(i)
      document.getElementById('tour')?.scrollIntoView({ block: 'start' })
    }
    read()
    addEventListener('hashchange', read)
    return () => removeEventListener('hashchange', read)
  }, [])
  return (
    <div className="mk-tour">
      <Tabs id="tour" className="mk-tabs" label="Areas of CoachMetric" at={at} onPick={setAt} items={STOPS.map((s) => ({ key: s.key, label: s.tab }))} />
      {STOPS.map((s, i) => {
        const box = s.mark ? markOf(s.shot, s.mark[0]) : undefined
        return (
          <div key={s.key} role="tabpanel" id={`tour-p-${s.key}`} aria-labelledby={`tour-t-${s.key}`} hidden={i !== at} className="mk-stop">
            <div className="mk-stoptext">
              <h3>{s.h}</h3>
              <p>{s.p}</p>
              <dl><div><dt>Instead of</dt><dd>{s.instead}</dd></div><div><dt>You get</dt><dd>{s.gain}</dd></div></dl>
              <Enlarge name={s.shot} alt={s.alt} />
            </div>
            <div className="mk-screen">
              <Shot name={s.shot} narrow={s.narrow} narrowSizes="(max-width: 420px) 88vw, 370px" sizes="(min-width: 1360px) 900px, (min-width: 1024px) 66vw, 92vw" alt={s.alt} />
              {box && s.mark ? <span className={`mk-mark${s.mark[2] ? ' below' : ''}`} aria-hidden="true" style={{ left: `${box[0]}%`, top: `${box[1]}%`, width: `${box[2]}%`, height: `${box[3]}%` }}><b>{s.mark[1]}</b></span> : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}
