import Link from 'next/link'
import { loadCoach } from '@/lib/app/context'
import { DuplicateButton } from './DuplicateButton'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { cap } from '@/lib/app/exercises'
import { ProgrammeTabs } from '@/components/programmes/ProgrammeTabs'
import { TEMPLATES, slugOf, suggestedFor, templateByKey } from '@/lib/app/library'
import { focusOf, sessionTone, totalSets, matchesFilter, parseFilter, PROG_FILTERS } from '@/lib/app/programmes'

export const dynamic = 'force-dynamic'

type Row = {
  id: string; name: string
  programme_versions: { version: number; published_at: string | null; weeks: number | null; template_key: string | null
    programme_days: { week: number; session_id: string; rx: number }[]
    programme_sessions: { id: string; name: string; position: number; session_exercises: { sets: number; exercises: { muscle_group: string } | null }[] }[] }[]
}

export default async function Programmes({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ show?: string; q?: string }> }) {
  const { ws } = await params
  const sp = await searchParams
  const show = parseFilter(sp.show)
  const q = (sp.q ?? '').trim().slice(0, 80)
  const { supabase, today } = await loadCoach(ws)
  const [{ data: raw, error }, assigned] = await Promise.all([
    supabase.from('programmes')
      .select('id, name, programme_versions(version, published_at, weeks, template_key, programme_days(week, session_id, rx), programme_sessions(id, name, position, session_exercises(sets, exercises(muscle_group))))')
      .eq('workspace_id', ws).is('archived_at', null).order('name').limit(100),
    // Active clients on each programme now or from a later start date.
    supabase.from('programme_assignments').select('client_id, programme_versions!inner(programme_id), client_profiles!inner(archived_at)')
      .eq('workspace_id', ws).is('client_profiles.archived_at', null).or(`ends_on.is.null,ends_on.gte.${today}`).limit(5000),
  ])
  if (error) throw new Error('load_failed')
  const data = (raw ?? []) as unknown as Row[]
  const clients = new Map<string, Set<string>>()
  for (const a of (assigned.data ?? []) as unknown as { client_id: string; programme_versions: { programme_id: string } }[]) {
    const k = a.programme_versions.programme_id
    if (!clients.has(k)) clients.set(k, new Set())
    clients.get(k)!.add(a.client_id)
  }
  const cards = data.map((p) => {
    const pub = p.programme_versions.filter((v) => v.published_at).map((v) => v.version)
    const draft = p.programme_versions.some((v) => !v.published_at)
    // Sessions from the live version, or from the draft if nothing is live yet.
    const shown = [...p.programme_versions].filter((v) => !pub.length || v.published_at).sort((a, b) => b.version - a.version)[0]
    const sessions = [...(shown?.programme_sessions ?? [])].sort((a, b) => a.position - b.position)
    const ex = sessions.flatMap((s) => s.session_exercises.map((x) => ({ sets: x.sets, muscle_group: x.exercises?.muscle_group ?? null })))
    // A scheduled programme can repeat a session within a week, so count its busiest ordinary week by session.
    const weeks = shown?.weeks ?? null
    const perWeek = weeks ? Math.max(0, ...Array.from({ length: weeks }, (_, i) => (shown?.programme_days ?? []).filter((d) => d.week === i + 1).length)) : sessions.length
    const suggested = shown?.template_key ? null : suggestedFor(p.name)
    return { weeks, perWeek, suggested, from: templateByKey(shown?.template_key), id: p.id, name: p.name, live: pub.length ? Math.max(...pub) : null, draft, sessions, focus: focusOf(ex), sets: totalSets(ex), clients: clients.get(p.id)?.size ?? 0 }
  })
  const counts = Object.fromEntries(PROG_FILTERS.map((f) => [f.key, cards.filter((c) => matchesFilter({ live: c.live !== null, draft: c.draft, clients: c.clients }, f.key)).length]))
  const shownCards = cards.filter((c) => matchesFilter({ live: c.live !== null, draft: c.draft, clients: c.clients }, show) && (!q || c.name.toLowerCase().includes(q.toLowerCase())))
  const href = (f: string) => `/coach/${ws}/programmes${f === 'all' && !q ? '' : `?${new URLSearchParams({ ...(f === 'all' ? {} : { show: f }), ...(q ? { q } : {}) })}`}`
  const live = counts.live ?? 0
  return (
    <>
      <PageHeader title="Programmes" sub={data.length ? `${data.length} ${data.length === 1 ? 'programme' : 'programmes'} · ${live} live` : undefined}
        actions={<>
          <Link className="btn secondary" href={`/coach/${ws}/programmes/templates`}>Browse templates</Link>
          <Link className="btn" href={`/coach/${ws}/programmes/new`}>New programme</Link>
        </>} />
      <ProgrammeTabs ws={ws} on="own" own={data.length} templates={TEMPLATES.length} />
      {!data.length ? (
        <div className="card"><EmptyState photo="strength" title="No programmes yet" action={<Link className="btn" href={`/coach/${ws}/programmes/templates`}>Browse templates</Link>}>
          <p>Pick one of the {TEMPLATES.length} ready-made templates, or start blank and build your own.</p>
        </EmptyState></div>
      ) : (
        <>
          <div className="pg-bar">
            <nav className="pg-filters" aria-label="Show programmes">
              {PROG_FILTERS.map((f) => (
                <Link key={f.key} href={href(f.key)} className={`pg-chip f-${f.key}`} aria-current={show === f.key ? 'page' : undefined}>
                  {f.label}<span className="pg-n">{counts[f.key]}</span>
                </Link>
              ))}
            </nav>
            {data.length > 6 ? (
              <form className="pg-search" role="search" action={`/coach/${ws}/programmes`}>
                {show !== 'all' ? <input type="hidden" name="show" value={show} /> : null}
                <label htmlFor="pg-q" className="sr">Find a programme</label>
                <input id="pg-q" name="q" type="search" defaultValue={q} placeholder="Find a programme" />
              </form>
            ) : null}
          </div>
          {!shownCards.length ? (
            <div className="card"><EmptyState title="Nothing here" action={<Link className="btn secondary" href={`/coach/${ws}/programmes`}>Show all programmes</Link>}>
              <p>No programme matches {q ? <>“{q}”</> : 'this filter'}.</p>
            </EmptyState></div>
          ) : (
            <ul className="pg-grid">
              {shownCards.map((p) => (
                <li key={p.id} className="pg-card">
                  <span className="pg-state">
                    {p.live !== null ? <span className="pg-badge live">Live · v{p.live}</span> : null}
                    {p.draft ? <span className="pg-badge draft">{p.live !== null ? 'Draft changes' : 'Draft'}</span> : null}
                  </span>
                  <div className="pg-body">
                    <h2 className="pg-name"><Link href={`/coach/${ws}/programmes/${p.id}`} className="pg-open">{p.name}</Link></h2>
                    <p className="pg-meta small">
                      {p.weeks ? `${p.weeks} weeks · ${p.perWeek} days a week` : <>{p.sessions.length} {p.sessions.length === 1 ? 'session' : 'sessions'} · {p.sets} sets a week</>}
                    </p>
                    {p.sessions.length ? (
                      <ol className="pg-sessions" aria-label="Sessions">
                        {p.sessions.map((s, i) => <li key={i} className={`st-${sessionTone(i)}`}><span className="pgb-dot" aria-hidden="true">{i + 1}</span>{s.name}</li>)}
                      </ol>
                    ) : <p className="small muted pg-none">No sessions yet</p>}
                    {p.focus.length ? (
                      <p className="pg-focus"><span className="sr">Focus: </span>
                        {p.focus.map((t) => <span key={t} className={`mtag sm tn-${t}`}>{t === 'full' ? 'Full body' : cap(t)}</span>)}
                      </p>
                    ) : null}
                    {p.from ? <p className="small muted pg-from">From the template {p.from.name}</p> : null}
                    {p.suggested ? <p className="small pg-from">Suggested template: <Link href={`/coach/${ws}/programmes/templates/${slugOf(p.suggested)}`}>{p.suggested.name}</Link></p> : null}
                  </div>
                  <div className="pg-foot">
                    <span className={`pg-clients${p.clients ? '' : ' none'}`} title="Active clients on this programme now or from a later start date">
                      {p.clients ? `${p.clients} ${p.clients === 1 ? 'client' : 'clients'}` : 'No clients yet'}
                    </span>
                    <span className="pg-actions">
                      <DuplicateButton ws={ws} programmeId={p.id} name={p.name} compact />
                      <Link className="link small" href={`/coach/${ws}/programmes/${p.id}/preview`} aria-label={`Preview and assign ${p.name}`}>Preview</Link>
                      <Link className="btn small secondary" href={`/coach/${ws}/programmes/${p.id}`} aria-label={`Edit ${p.name}`}>Edit</Link>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}
