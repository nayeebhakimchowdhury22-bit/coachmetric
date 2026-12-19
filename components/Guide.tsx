'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'

export type Step = { title: string; body: string; href?: string; link?: string }
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

// A short step-by-step guide that can be replayed any time. Finishing it is remembered on this device only.
export function Guide({ id, title, intro, steps, install }: { id: string; title: string; intro: string; steps: Step[]; install?: boolean }) {
  const key = `cm-guide:${id}`
  const [i, setI] = useState<number | null>(null)
  const [finished, setFinished] = useState(false)
  const [installer, setInstaller] = useState<InstallEvent | null>(null)
  const [standalone, setStandalone] = useState(false)
  useEffect(() => {
    try { setFinished(localStorage.getItem(key) === 'done') } catch { /* storage blocked */ }
    if (!install) return
    setStandalone(window.matchMedia('(display-mode: standalone)').matches)
    const on = (e: Event) => { e.preventDefault(); setInstaller(e as InstallEvent) }
    window.addEventListener('beforeinstallprompt', on)
    return () => window.removeEventListener('beforeinstallprompt', on)
  }, [key, install])
  const finish = () => { setI(null); setFinished(true); try { localStorage.setItem(key, 'done') } catch { /* storage blocked */ } }
  const s = i === null ? null : steps[i]!
  return (
    <section className="card guide" aria-labelledby={`${id}-h`}>
      <div className="spread">
        <h2 id={`${id}-h`} style={{ margin: 0 }}>{title}</h2>
        {finished && i === null ? <span className="pill">Finished</span> : null}
      </div>
      <p className="small muted">{intro}</p>
      {install && standalone ? <p className="small"><strong>You're using the installed app.</strong></p> : null}
      {install && installer && !standalone ? (
        <p><button type="button" className="btn small" onClick={async () => { await installer.prompt(); await installer.userChoice; setInstaller(null) }}>Install CoachMetric</button></p>
      ) : null}
      {s === null ? (
        <button type="button" className="btn small secondary" onClick={() => setI(0)}>{finished ? 'Replay' : 'Start'} ({steps.length} steps)</button>
      ) : (
        <div className="guidestep" aria-live="polite">
          <p className="small muted" style={{ margin: 0 }}>Step {i! + 1} of {steps.length}</p>
          <ol className="guidedots" aria-hidden="true">{steps.map((_, k) => <li key={k} className={k <= i! ? 'on' : ''} />)}</ol>
          <h3 style={{ margin: '4px 0' }}>{s.title}</h3>
          <p style={{ marginTop: 0 }}>{s.body}</p>
          {s.href ? <p><Link className="link" href={s.href}>{s.link ?? 'Show me'}</Link></p> : null}
          <p className="row">
            <button type="button" className="btn small secondary" disabled={i === 0} onClick={() => setI(i! - 1)}>Back</button>
            {i! < steps.length - 1
              ? <button type="button" className="btn small" onClick={() => setI(i! + 1)}>Next</button>
              : <button type="button" className="btn small" onClick={finish}>Done</button>}
            <button type="button" className="btn small secondary" onClick={() => setI(null)}>Close</button>
          </p>
        </div>
      )}
    </section>
  )
}
