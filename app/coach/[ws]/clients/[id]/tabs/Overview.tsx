import Link from 'next/link'
import { addDays, sevenDayMean, weekStart } from '@/lib/domain/dates'
import { formatMetric, weightUnit } from '@/lib/domain/units'
import { dayActivity } from '@/lib/app/activity'
import { loadDaily, dailyPoints } from '@/lib/app/client-series'
import { DayGrid } from '@/components/charts/DayGrid'
import { Series } from '@/components/charts/Series'
import { Icon, type IconName } from '@/components/Icon'
import { aiOn } from '@/lib/ai/server'
import { ClientAiSection } from '@/components/ai/ClientAiSection'
import { dayLabel, type Ctx } from './ctx'

const ago = (iso: string, now: Date, tz: string) => {
  const h = (now.getTime() - Date.parse(iso)) / 3600000
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min ago`
  if (h < 24) return `${Math.round(h)} h ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: tz })
}

export async function OverviewTab({ supabase, ws, id, client, row, today, units, tz }: Ctx) {
  const gridFrom = addDays(weekStart(today), -7 * 25) // 26 weeks, Monday first
  const [ai, daily, workouts, sessions, checkins, done] = await Promise.all([
    aiOn(supabase, ws),
    loadDaily(supabase, id, gridFrom, today),
    supabase.from('workout_logs').select('id, local_date, completed_at, programme_sessions(name)').eq('client_id', id).gte('local_date', gridFrom).order('local_date', { ascending: false }).limit(200),
    client.archived_at ? Promise.resolve({ data: [] }) : supabase.rpc('calendar_sessions', { ws, client: id, from_d: today, to_d: addDays(today, 6) }),
    supabase.from('weekly_checkins').select('id, week_start, submitted_at, checkin_reviews(reviewed_at, acknowledged_at)').eq('client_id', id).order('submitted_at', { ascending: false }).limit(4),
    supabase.from('client_actions').select('id, body_snapshot, completed_at').eq('client_id', id).not('completed_at', 'is', null).order('completed_at', { ascending: false }).limit(4),
  ])
  const obsList = [...daily.obs].flatMap(([k, m]) => [...m.keys()].map((d) => ({ local_date: d, metric_key: k })))
  const cells = dayActivity({ from: gridFrom, to: addDays(weekStart(today), 6), today, joined: row.joined, obs: obsList, workouts: workouts.data ?? [] })
  const ser = (k: string) => [...(daily.obs.get(k) ?? new Map<string, number>())].map(([date, value]) => ({ date, value }))
  const target = (k: string) => daily.targets.find((t) => t.metric_key === k && t.starts_on <= today && (!t.ends_on || t.ends_on >= today))?.target ?? null
  const wk7 = (workouts.data ?? []).filter((w) => w.local_date > addDays(today, -7)).length
  const wFrom = addDays(today, -83) > row.joined ? addDays(today, -83) : row.joined // 12 weeks
  const weight = daily.weightOn ? dailyPoints(daily, 'weight', wFrom, today, units) : null

  type S = { session_name: string; local_date: string; local_time: string | null; moved: boolean }
  const next = ((sessions.data ?? []) as S[]).sort((a, b) => a.local_date.localeCompare(b.local_date) || (a.local_time ?? '').localeCompare(b.local_time ?? ''))
  type Ev = { at: string; icon: IconName; text: string; href?: string }
  const now = new Date()
  const events: Ev[] = []
  for (const c of checkins.data ?? []) {
    const r = Array.isArray(c.checkin_reviews) ? c.checkin_reviews[0] : c.checkin_reviews as { reviewed_at: string; acknowledged_at: string | null } | null
    const wl = new Date(c.week_start + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    events.push({ at: c.submitted_at, icon: 'check', text: `Sent the check-in for the week of ${wl}`, href: `/coach/${ws}/review/${c.id}` })
    if (r?.reviewed_at) events.push({ at: r.reviewed_at, icon: 'mail', text: `You replied to the week of ${wl}`, href: `/coach/${ws}/review/${c.id}` })
    if (r?.acknowledged_at) events.push({ at: r.acknowledged_at, icon: 'checkCircle', text: `Read your reply for the week of ${wl}` })
  }
  for (const w of (workouts.data ?? []).slice(0, 6)) events.push({ at: w.completed_at, icon: 'dumbbell', text: `Logged ${(w.programme_sessions as unknown as { name: string } | null)?.name ?? 'a workout'}` })
  for (const a of done.data ?? []) events.push({ at: a.completed_at!, icon: 'checkCircle', text: `Ticked off “${a.body_snapshot}”` })
  const timeline = events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)

  const avg = (k: string, name: string) => {
    const s = sevenDayMean(ser(k), today), t = target(k)
    return (
      <div><dt>{name}</dt>
        <dd>{s.mean === null ? <span className="muted">No entries</span> : <><strong>{formatMetric(k, s.mean, units)}</strong><span className="muted"> avg · {s.days} day{s.days === 1 ? '' : 's'}</span></>}
          {t !== null ? <span className="muted"> · target {formatMetric(k, t, units)}</span> : null}</dd></div>
    )
  }

  return (
    <div className="tabgrid">
      <div className="stack">
        {row.reasons.length ? (
          <section className="card panel">
            <div className="panelbar"><h2>Needs your attention</h2></div>
            <ul className="rowlist">{row.reasons.map((r) => (
              <li key={r.kind}><span>{r.text}</span>
                {r.kind === 'waiting' || r.kind === 'overdue' || r.kind === 'draft' ? (row.checkinId ? <Link className="btn small" href={`/coach/${ws}/review/${row.checkinId}`}>{r.kind === 'draft' ? 'Finish reply' : 'Review'}</Link> : null)
                  : r.kind === 'skip' ? <Link className="btn small secondary" href={`/coach/${ws}/checkins?view=skips`}>Answer</Link>
                  : r.kind === 'actions' ? <Link className="btn small secondary" href={`/coach/${ws}/clients/${id}?tab=goals`}>See actions</Link>
                  : r.kind === 'intake' ? <Link className="btn small secondary" href={`/coach/${ws}/clients/${id}?tab=checkins#intake`}>Details</Link> : null}
              </li>
            ))}</ul>
          </section>
        ) : null}
        <section className="card panel">
          <div className="panelbar"><h2>Logging</h2><span className="small muted">Last 26 weeks</span></div>
          <div className="chartbox"><DayGrid cells={cells} label="Logging, last 26 weeks" /></div>
        </section>
        {weight ? (
          <section className="card panel">
            <div className="panelbar"><h2>Body weight</h2><Link className="small" href={`/coach/${ws}/clients/${id}?tab=progress`}>All progress</Link></div>
            <div className="chartbox"><Series name="Weight" unit={weightUnit(units)} dp={1} kind="line" avg7 headline="trend" points={weight} targetName="Phase plan" periodName="over the last 12 weeks" empty="No weigh-ins in the last 12 weeks." /></div>
          </section>
        ) : null}
      </div>
      <div className="stack">
        {ai ? (
          <section className="card panel" id="ai-summary">
            <div className="panelbar"><h2>Weekly summary</h2><span className="small muted">Coach only</span></div>
            <ClientAiSection supabase={supabase} ws={ws} clientId={id} clientName={client.display_name} today={today} titled={false} />
          </section>
        ) : null}
        <section className="card panel">
          <div className="panelbar"><h2>Last 7 days</h2></div>
          <dl className="kvlist">
            {avg('steps', 'Steps')}
            {avg('sleep_hours', 'Sleep')}
            {avg('energy', 'Energy, 1 to 5')}
            {avg('hunger', 'Hunger, 1 to 5')}
            <div><dt>Workouts</dt><dd><strong>{wk7}</strong><span className="muted"> logged</span></dd></div>
          </dl>
        </section>
        {!client.archived_at ? (
          <section className="card panel">
            <div className="panelbar"><h2>Planned sessions</h2><span className="small muted">Next 7 days</span></div>
            {next.length ? <ul className="rowlist">{next.map((s) => (
              <li key={`${s.local_date}${s.session_name}${s.local_time}`}><span>{s.session_name}{s.moved ? <span className="small muted"> · moved</span> : null}</span>
                <span className="small muted">{s.local_date === today ? 'Today' : dayLabel(s.local_date)}{s.local_time ? ` · ${s.local_time.slice(0, 5)}` : ''}</span></li>
            ))}</ul> : <p className="panelempty">{row.programme ? 'Nothing planned. ' : 'No programme yet. '}<Link href={`/coach/${ws}/clients/${id}?tab=training#plan`}>Plan their week</Link></p>}
          </section>
        ) : null}
        <section className="card panel">
          <div className="panelbar"><h2>Recent activity</h2></div>
          {timeline.length ? (
            <ol className="timeline">{timeline.map((e, i) => (
              <li key={i}><span className="tlicon" aria-hidden="true"><Icon name={e.icon} size={13} /></span>
                <span>{e.href ? <Link href={e.href}>{e.text}</Link> : e.text}<time dateTime={e.at}>{ago(e.at, now, tz)}</time></span></li>
            ))}</ol>
          ) : <p className="panelempty">Nothing yet.</p>}
        </section>
      </div>
    </div>
  )
}
