import Link from 'next/link'
import { z } from 'zod'
import { loadCoach } from '@/lib/app/context'
import { addDays, localDate } from '@/lib/domain/dates'
import { sessionItems, checkinItems, monthDays, weekDays, summary, byTime, STATUS_TEXT, type Item, type Kind, type Planned } from '@/lib/app/calendar'
import { PageHeader } from '@/components/PageHeader'
import { Icon } from '@/components/Icon'

export const dynamic = 'force-dynamic'

const KINDS: { k: Kind; label: string }[] = [{ k: 'session', label: 'Planned sessions' }, { k: 'checkin', label: 'Check-ins' }, { k: 'workout', label: 'Extra workouts' }]
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const long = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const short = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthName = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const tone: Partial<Record<Item['status'], string>> = { missed: 'warn', overdue: 'warn', upcoming: 'grey', expected: 'grey', skipped: 'grey' }

// CM21 calendar: one place to see planned sessions, check-ins due and workouts, by week or month.
// Every date comes from its source record; nothing here stores a date of its own.
export default async function Calendar({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ws } = await params
  const sp = await searchParams
  const { supabase, today, workspace } = await loadCoach(ws)
  const view = sp.view === 'month' ? 'month' : 'week'
  const d = typeof sp.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) && !Number.isNaN(Date.parse(sp.d)) ? sp.d : today
  const client = typeof sp.client === 'string' && z.uuid().safeParse(sp.client).success ? sp.client : null
  const showRaw = sp.f ? ([] as string[]).concat(sp.show ?? []) : KINDS.map((k) => k.k)
  const show = new Set(KINDS.map((k) => k.k).filter((k) => showRaw.includes(k)))
  const days = view === 'month' ? monthDays(d) : weekDays(d)
  const from = days[0]!, to = days[days.length - 1]!

  const [clients, planned, logs, sent, skips] = await Promise.all([
    supabase.from('client_profiles').select('id, display_name, created_at, checkin_day').eq('workspace_id', ws).is('archived_at', null).order('display_name').limit(500),
    supabase.rpc('calendar_sessions', { ws, client, from_d: from, to_d: to }),
    (client ? supabase.from('workout_logs').select('id, client_id, session_id, local_date, programme_sessions(name)').eq('client_id', client)
      : supabase.from('workout_logs').select('id, client_id, session_id, local_date, programme_sessions(name)').eq('workspace_id', ws)).gte('local_date', from).lte('local_date', to).limit(3000),
    supabase.from('weekly_checkins').select('id, client_id, week_start').eq('workspace_id', ws).gte('week_start', addDays(from, -13)).lte('week_start', to).limit(3000),
    supabase.from('checkin_skip_requests').select('client_id, week_start').eq('workspace_id', ws).eq('status', 'approved').gte('week_start', addDays(from, -13)).lte('week_start', to).limit(3000),
  ])
  if (clients.error || planned.error || logs.error || sent.error || skips.error) throw new Error('load_failed')
  const names = new Map((clients.data ?? []).map((c) => [c.id, c.display_name as string]))
  const scoped = (clients.data ?? []).filter((c) => !client || c.id === client)
  const items = [
    ...sessionItems((planned.data ?? []).map((p: Planned & { local_time: string }) => ({ ...p, local_time: p.local_time.slice(0, 5) })),
      (logs.data ?? []).map((l) => ({ id: l.id, client_id: l.client_id, session_id: l.session_id, local_date: l.local_date, session_name: (l.programme_sessions as unknown as { name: string } | null)?.name ?? null })), today),
    ...checkinItems(scoped.map((c) => ({ id: c.id, name: c.display_name, joined: localDate(new Date(c.created_at), workspace.time_zone), day: c.checkin_day })), sent.data ?? [], skips.data ?? [], from, to, today),
  ].filter((i) => show.has(i.kind) && names.has(i.client_id)).sort(byTime)
  const on = (day: string) => items.filter((i) => i.date === day)

  const q = (o: Record<string, string | null>) => {
    const u = new URLSearchParams()
    const all = { view, d, client, ...o }
    for (const [k, v] of Object.entries(all)) if (v) u.set(k, v)
    if (sp.f) { u.set('f', '1'); for (const k of show) u.append('show', k) }
    return `/coach/${ws}/calendar?${u}`
  }
  const prev = view === 'month' ? `${addDays(d.slice(0, 8) + '01', -1).slice(0, 8)}01` : addDays(d, -7)
  const next = view === 'month' ? `${addDays(d.slice(0, 8) + '28', 7).slice(0, 8)}01` : addDays(d, 7)
  const back = encodeURIComponent(q({}))
  const href = (i: Item) => i.kind === 'checkin' && i.ref ? `/coach/${ws}/review/${i.ref}` : `/coach/${ws}/clients/${i.client_id}${i.kind === 'session' ? '#plan' : ''}`

  return (
    <div className="calwrap">
      <PageHeader title="Calendar" sub={`${view === 'month' ? monthName(d) : `${short(from)} to ${short(to)}`}${client ? ` · ${names.get(client) ?? ''}` : ''}`}
        actions={
          <nav className="calnav" aria-label="Calendar period">
            <span className="seg" role="group" aria-label="View">
              <Link href={q({ view: 'week' })} aria-current={view === 'week' ? 'page' : undefined}>Week</Link>
              <Link href={q({ view: 'month' })} aria-current={view === 'month' ? 'page' : undefined}>Month</Link>
            </span>
            <span className="seg" role="group" aria-label="Move through time">
              <Link href={q({ d: prev })} aria-label={`Previous ${view}`}>←</Link>
              <Link href={q({ d: today })}>Today</Link>
              <Link href={q({ d: next })} aria-label={`Next ${view}`}>→</Link>
            </span>
          </nav>
        } />

      <details className="card calfilterbox" open={!!sp.f}>
      <summary><strong>Filters</strong> <span className="small muted">{client ? names.get(client) : 'All clients'} · {show.size === KINDS.length ? 'everything' : KINDS.filter((k) => show.has(k.k)).map((k) => k.label.toLowerCase()).join(', ') || 'nothing'}</span></summary>
      <form className="calfilter" method="get" action={`/coach/${ws}/calendar`}>
        <input type="hidden" name="view" value={view} /><input type="hidden" name="d" value={d} /><input type="hidden" name="f" value="1" />
        <div><label htmlFor="cal-client">Client</label>
          <select id="cal-client" name="client" defaultValue={client ?? ''}><option value="">All clients</option>{(clients.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}</select></div>
        <fieldset><legend>Show</legend>
          {KINDS.map((k) => <label key={k.k} className="check"><input type="checkbox" name="show" value={k.k} defaultChecked={show.has(k.k)} /> {k.label}</label>)}
        </fieldset>
        <button className="btn small" type="submit">Apply</button>
      </form>
      </details>

      {!items.length ? <p className="card calempty"><Icon name="calendar" size={18} /> Nothing in this {view}. Plan sessions from a client's page under Weekly plan.</p> : null}

      {view === 'week' ? (
        <div className="calweek">
          {days.map((day) => {
            const list = on(day)
            return (
              <section key={day} className={`calday${day === today ? ' today' : ''}${list.length ? '' : ' empty'}`} aria-label={long(day)}>
                <h2 className="calhead"><span>{DOW[days.indexOf(day)]}</span> <strong>{Number(day.slice(8))}</strong>{day === today ? <span className="sr"> (today)</span> : null}</h2>
                <ul>
                  {list.map((i) => (
                    <li key={i.key} className={`calitem k-${i.kind} st-${i.status}`}>
                      <Link href={href(i)}>
                        {i.time ? <span className="caltime">{i.time}</span> : null}
                        <span className="calttl">{i.title}</span>
                        {!client ? <span className="calwho">{names.get(i.client_id)}</span> : null}
                      </Link>
                      <span className={`pill ${tone[i.status] ?? ''}`}>{STATUS_TEXT[i.status]}</span>
                      {i.note ? <span className="small muted calnote">{i.note}</span> : null}
                      {i.move ? <Link className="small calmove" href={`/coach/${ws}/calendar/move?rule=${i.move.rule}&on=${i.move.on}&back=${back}`}>Move<span className="sr"> {i.title} for {names.get(i.client_id)}</span></Link> : null}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      ) : (
        <>
          <div className="calmonth" role="table" aria-label={monthName(d)}>
            <div role="row" className="calrow">{DOW.map((w) => <span role="columnheader" key={w} className="calcolh">{w}</span>)}</div>
            {Array.from({ length: 6 }, (_, r) => (
              <div role="row" className="calrow" key={r}>
                {days.slice(r * 7, r * 7 + 7).map((day) => {
                  const list = on(day)
                  return (
                    <div role="cell" key={day} className={`calcell${day.slice(5, 7) !== d.slice(5, 7) ? ' out' : ''}${day === today ? ' today' : ''}`}>
                      <Link href={q({ view: 'week', d: day })} className="calnum" aria-label={`${long(day)}, open the week`}>{Number(day.slice(8))}</Link>
                      {client ? list.slice(0, 3).map((i) => <span key={i.key} className={`calmini k-${i.kind} st-${i.status}`}>{i.time ? `${i.time} ` : ''}{i.title}</span>)
                        : summary(list).map((s) => <span key={s} className="calmini">{s}</span>)}
                      {client && list.length > 3 ? <span className="calmini muted">+{list.length - 3} more</span> : null}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
          <ul className="calagenda" aria-label="Days with something on">
            {days.filter((day) => day.slice(5, 7) === d.slice(5, 7) && on(day).length).map((day) => (
              <li key={day}><Link href={q({ view: 'week', d: day })}><strong>{short(day)}</strong> <span className="small">{summary(on(day)).join(', ')}</span></Link></li>
            ))}
          </ul>
        </>
      )}
      <p className="small muted">Times are in {workspace.time_zone.replace('_', ' ')}. Check-ins show on each client’s check-in day, which you set when you invite them or on their Account tab.</p>
    </div>
  )
}
