import '@/app/clients.css'
import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, sevenDayMean } from '@/lib/domain/dates'
import { formatMetric, fromKg, weightUnit, type Units } from '@/lib/domain/units'
import { dayActivity } from '@/lib/app/activity'
import { statusOf, type DirRow } from '@/lib/app/directory'
import { Icon } from '../Icon'
import { DayStrip } from '../charts/DayGrid'
import { Drawer } from './Drawer'
import { NextCheckin, initials, short, signedWeight } from './bits'
import { InlineTarget } from './InlineTarget'
import { ClientAiSection } from '../ai/ClientAiSection'

export type PreviewNav = { prevHref: string | null; nextHref: string | null; prevName: string | null; nextName: string | null; at: number; total: number; view: string }

// Quick look at one client from a list: status and why, the last two weeks of logging, this week's
// averages against targets (editable in place), open actions and the next planned sessions. From the
// Clients list it also steps to the previous or next client in the same filtered list, and carries
// the latest check-ins and the reply composer (children).
export async function ClientPreview({ supabase, ws, row, today, units, closeHref, nav, children, ai = false }: {
  supabase: SupabaseClient; ws: string; row: DirRow; today: string; units: Units; closeHref: string; nav?: PreviewNav; children?: React.ReactNode
  ai?: boolean // AI assistance on: weekly summary and "Ask about this client"
}) {
  const id = row.id
  const from = addDays(today, -27)
  const [obs, workouts, targets, settings, actions, sessions] = await Promise.all([
    supabase.from('metric_observations').select('local_date, metric_key, value').eq('client_id', id).gte('local_date', from).lte('local_date', today).limit(1000),
    supabase.from('workout_logs').select('local_date').eq('client_id', id).gte('local_date', from).lte('local_date', today).limit(200),
    supabase.from('client_targets').select('metric_key, target').eq('client_id', id).is('ends_on', null),
    supabase.from('client_metric_settings').select('metric_key, enabled').eq('client_id', id),
    supabase.from('client_actions').select('id, body_snapshot, due_on').eq('client_id', id).is('completed_at', null).order('due_on').limit(4),
    row.status === 'archived' ? Promise.resolve({ data: [] }) : supabase.rpc('calendar_sessions', { ws, client: id, from_d: today, to_d: addDays(today, 6) }),
  ])
  const o = (obs.data ?? []).map((r) => ({ local_date: r.local_date as string, metric_key: r.metric_key as string, value: Number(r.value) }))
  const cells = dayActivity({ from: addDays(today, -13), to: today, today, joined: row.joined, obs: o, workouts: workouts.data ?? [] })
  const series = (k: string) => o.filter((r) => r.metric_key === k).map((r) => ({ date: r.local_date, value: r.value }))
  const target = (k: string) => { const t = targets.data?.find((x) => x.metric_key === k); return t ? Number(t.target) : null }
  const weightOn = !!settings.data?.find((s) => s.metric_key === 'weight' && s.enabled)
  const wNow = sevenDayMean(series('weight'), today), wThen = sevenDayMean(series('weight'), addDays(today, -21))
  const st = statusOf(row.status)
  type S = { session_name: string; local_date: string; local_time: string | null }
  const next = ((sessions.data ?? []) as S[]).sort((a, b) => a.local_date.localeCompare(b.local_date) || (a.local_time ?? '').localeCompare(b.local_time ?? '')).slice(0, 3)

  const avgLine = (k: 'steps' | 'sleep_hours', name: string) => {
    const s = sevenDayMean(series(k), today), t = target(k)
    return (
      <div className="pvfact">
        <dt>{name}, last 7 days</dt>
        <dd>{s.mean === null ? <span className="muted">No entries</span> : <><strong>{formatMetric(k, s.mean, units)}</strong> <span className="muted">avg of {s.days} day{s.days === 1 ? '' : 's'}</span></>}
          {t !== null ? <span className="muted"> · target {formatMetric(k, t, units)}</span> : null}</dd>
      </div>
    )
  }

  return (
    <Drawer title="Client preview" label={`Preview of ${row.name}`} closeHref={closeHref} returnTo={`pv-${id}`}
      bar={nav ? (
        <nav className="pvnav" aria-label="Clients in this list">
          <span className="small muted tnum" aria-live="polite">{nav.at + 1} of {nav.total} · {nav.view}</span>
          {nav.prevHref ? <Link className="iconbtn" href={nav.prevHref} scroll={false} data-pvprev aria-label={`Previous client: ${nav.prevName}`} title="Previous (K)"><Icon name="arrowUp" size={16} /></Link>
            : <span className="iconbtn" aria-disabled="true"><Icon name="arrowUp" size={16} /></span>}
          {nav.nextHref ? <Link className="iconbtn" href={nav.nextHref} scroll={false} data-pvnext aria-label={`Next client: ${nav.nextName}`} title="Next (J)"><Icon name="arrowDown" size={16} /></Link>
            : <span className="iconbtn" aria-disabled="true"><Icon name="arrowDown" size={16} /></span>}
        </nav>
      ) : null}>
      <div className="pvhead">
        <span className="avatar lg" aria-hidden="true">{initials(row.name)}</span>
        <div>
          <p className="pvname">{row.name}</p>
          <p className="small muted">{row.goalLabel}{row.programme ? ` · ${row.programme.name}` : ' · No programme'}</p>
        </div>
      </div>
      <p className="pvstatus"><span className={`sbadge ${st.tone}`} title={st.define}>{st.label}</span></p>
      {row.reasons.length ? <ul className="pvreasons">{row.reasons.map((r) => <li key={r.kind}>{r.text}</li>)}</ul> : null}
      <div className="pvacts">
        <Link className="btn" href={`/coach/${ws}/clients/${id}`}>Open profile</Link>
        {row.checkinId ? <Link className="btn secondary" href={`/coach/${ws}/review/${row.checkinId}`}><Icon name="check" size={15} /> Full review</Link> : null}
        <Link className="btn secondary" href={`/coach/${ws}/messages/${id}`}><Icon name="message" size={15} /> Message</Link>
      </div>

      {ai ? <section className="pvsec" aria-label="Summary and questions"><ClientAiSection supabase={supabase} ws={ws} clientId={id} clientName={row.name} today={today} compact /></section> : null}

      <section className="pvsec" aria-labelledby="pv-log">
        <h3 id="pv-log">Last 14 days</h3>
        <DayStrip cells={cells} />
      </section>

      <section className="pvsec" aria-labelledby="pv-facts">
        <h3 id="pv-facts">Overview</h3>
        <dl className="pvfacts">
          <div className="pvfact"><dt>Next check-in</dt><dd><NextCheckin next={row.next} /></dd></div>
          <div className="pvfact"><dt>Check-ins, last 4 weeks</dt><dd>{row.rate.of ? <><strong>{row.rate.sent}</strong> of {row.rate.of}</> : <span className="muted">No full week yet</span>}</dd></div>
          <div className="pvfact"><dt>Last logged</dt><dd>{row.lastLogged ? short(row.lastLogged) : <span className="muted">Nothing yet</span>}</dd></div>
          <div className="pvfact"><dt>Coaching since</dt><dd>{short(row.joined)}</dd></div>
          {avgLine('steps', 'Steps')}
          {avgLine('sleep_hours', 'Sleep')}
          {weightOn ? (
            <div className="pvfact"><dt>Weight, 7-day average</dt>
              <dd>{wNow.mean === null ? <span className="muted">No weigh-ins this week</span> : <><strong>{fromKg(wNow.mean, units).toFixed(1)} {weightUnit(units)}</strong>
                {wThen.mean !== null ? <span className="muted"> · {signedWeight(wNow.mean - wThen.mean, units)} vs 3 weeks earlier</span> : null}</>}</dd></div>
          ) : null}
        </dl>
      </section>

      {children}

      {row.status !== 'archived' ? (
        <section className="pvsec" aria-labelledby="pv-tg">
          <h3 id="pv-tg">Daily targets</h3>
          <dl className="pvfacts">
            <InlineTarget ws={ws} clientId={id} metric="steps" label="Steps target" value={target('steps')} today={today} unit="steps" step={500} min={1000} max={40000} />
            <InlineTarget ws={ws} clientId={id} metric="sleep_hours" label="Sleep target" value={target('sleep_hours')} today={today} unit="hours" step={0.25} min={4} max={12} />
          </dl>
        </section>
      ) : null}

      {actions.data?.length ? (
        <section className="pvsec" aria-labelledby="pv-acts">
          <h3 id="pv-acts">Open actions</h3>
          <ul className="pvlist">{actions.data.map((a) => (
            <li key={a.id}><span>{a.body_snapshot}</span><span className={`small ${a.due_on < today ? 'late' : 'muted'}`}>{a.due_on < today ? 'Overdue, ' : 'Due '}{short(a.due_on)}</span></li>
          ))}</ul>
        </section>
      ) : null}

      {row.status !== 'archived' ? (
        <section className="pvsec" aria-labelledby="pv-plan">
          <h3 id="pv-plan">Planned sessions, next 7 days</h3>
          {next.length ? <ul className="pvlist">{next.map((s) => (
            <li key={`${s.local_date}${s.session_name}`}><span>{s.session_name}</span><span className="small muted">{s.local_date === today ? 'Today' : short(s.local_date)}{s.local_time ? ` · ${s.local_time.slice(0, 5)}` : ''}</span></li>
          ))}</ul> : <p className="small muted">{row.programme ? 'No sessions planned on the calendar.' : 'No programme assigned.'}</p>}
        </section>
      ) : null}
    </Drawer>
  )
}
