import Link from 'next/link'
import { Icon } from '@/components/Icon'

export type StartStep = { key: string; title: string; body: string; done: boolean; href: string; cta: string }

// A new coach's first three jobs, on Today until their first check-in reply is sent. What is done is read from the
// workspace itself, so there is nothing to tick. Only the next job has the main button.
export function GetStarted({ steps }: { steps: StartStep[] }) {
  const next = steps.find((s) => !s.done)
  const done = steps.filter((s) => s.done).length
  return (
    <section className="card panel getstarted" aria-labelledby="gs-h">
      <header className="panelbar"><h2 id="gs-h">Get started</h2><span className="small muted">{done} of {steps.length} done</span></header>
      <ol>
        {steps.map((s, i) => (
          <li key={s.key} className={s.done ? 'done' : s === next ? 'next' : undefined} aria-current={s === next ? 'step' : undefined}>
            <span className="gs-n" aria-hidden="true">{s.done ? <Icon name="check" size={14} /> : i + 1}</span>
            <div><h3>{s.title}{s.done ? <span className="sr"> (done)</span> : null}</h3>{s.done ? null : <p className="small muted">{s.body}</p>}</div>
            {s === next ? <Link className="btn small" href={s.href}>{s.cta}</Link> : null}
          </li>
        ))}
      </ol>
    </section>
  )
}
