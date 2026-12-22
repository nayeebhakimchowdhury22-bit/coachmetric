import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { ProgrammeTabs } from '@/components/programmes/ProgrammeTabs'
import { CopyTemplateButton } from '@/components/programmes/CopyTemplateButton'
import { LEVELS, TEMPLATES, slugOf } from '@/lib/app/library'
import { sessionTone } from '@/lib/app/programmes'

export const dynamic = 'force-dynamic'

const span = (r: number[]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`)

export default async function Templates({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ level?: string; days?: string; q?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  await loadCoach(ws)
  const level = LEVELS.find((l) => l.toLowerCase() === sp.level) ?? null
  const allDays = [...new Set(TEMPLATES.map((t) => t.days_per_week))].sort((a, b) => a - b)
  const days = allDays.find((d) => String(d) === sp.days) ?? null
  const q = (sp.q ?? '').trim().slice(0, 80)
  const hit = (t: (typeof TEMPLATES)[number]) => !q || [t.name, t.goal, t.kit, ...t.sessions.map((s) => s.name)].join(' ').toLowerCase().includes(q.toLowerCase())
  const shown = TEMPLATES.filter((t) => (!level || t.level === level) && (!days || t.days_per_week === days) && hit(t))
  const base = `/coach/${ws}/programmes/templates`
  const href = (o: { level?: string | null; days?: number | null }) => {
    const l = o.level === undefined ? level : o.level, d = o.days === undefined ? days : o.days
    const u = new URLSearchParams({ ...(l ? { level: l.toLowerCase() } : {}), ...(d ? { days: String(d) } : {}), ...(q ? { q } : {}) })
    return u.size ? `${base}?${u}` : base
  }
  return (
    <>
      <PageHeader title="Programmes" sub={`${TEMPLATES.length} ready-made programmes. Preview one, assign it as it is, or customise a copy.`}
        actions={<Link className="btn" href={`/coach/${ws}/programmes/new`}>New programme</Link>} />
      <ProgrammeTabs ws={ws} on="templates" templates={TEMPLATES.length} />
      <div className="pg-bar">
        <div className="pg-filterset">
          <nav className="pg-filters" aria-label="Level">
            <Link href={href({ level: null })} className="pg-chip" aria-current={level ? undefined : 'page'}>All levels</Link>
            {LEVELS.map((l) => <Link key={l} href={href({ level: l })} className="pg-chip" aria-current={level === l ? 'page' : undefined}>{l}</Link>)}
          </nav>
          <nav className="pg-filters" aria-label="Days a week">
            <Link href={href({ days: null })} className="pg-chip" aria-current={days ? undefined : 'page'}>Any days</Link>
            {allDays.map((d) => <Link key={d} href={href({ days: d })} className="pg-chip" aria-current={days === d ? 'page' : undefined} aria-label={`${d} days a week`}>{d}</Link>)}
          </nav>
        </div>
        <form className="pg-search" role="search" action={base}>
          {level ? <input type="hidden" name="level" value={level.toLowerCase()} /> : null}
          {days ? <input type="hidden" name="days" value={days} /> : null}
          <label htmlFor="tl-q" className="sr">Find a template</label>
          <input id="tl-q" name="q" type="search" defaultValue={q} placeholder="Find a template or kit" />
        </form>
      </div>
      {!shown.length ? (
        <div className="card"><EmptyState title="Nothing matches" action={<Link className="btn secondary" href={base}>Show all templates</Link>}><p>No template fits those choices.</p></EmptyState></div>
      ) : (
        <ul className="pg-grid">
          {shown.map((t) => (
            <li key={t.template_key} className="pg-card tl-card">
              <div className="pg-body">
                <p className="tl-goal">{t.goal} · {t.level}</p>
                <h2 className="pg-name"><Link href={`${base}/${slugOf(t)}`} className="pg-open">{t.name}</Link></h2>
                <p className="pg-meta small">{t.weeks} weeks · {t.days_per_week} days a week · {span(t.estimated_minutes)} min</p>
                <ol className="pg-sessions" aria-label="Sessions">
                  {t.sessions.map((s, i) => <li key={s.key} className={`st-${sessionTone(i)}`}><span className="pgb-dot" aria-hidden="true">{s.key}</span>{s.name}</li>)}
                </ol>
                <p className="small muted tl-kit"><span className="sr">Kit: </span>{t.kit}</p>
              </div>
              <div className="pg-foot">
                <span className="pg-clients">{span(t.working_sets_range)} sets a week</span>
                <span className="pg-actions">
                  <CopyTemplateButton ws={ws} slug={slugOf(t)} name={t.name} compact />
                  <Link className="btn small" href={`${base}/${slugOf(t)}`} aria-label={`Preview ${t.name}`}>Preview</Link>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
