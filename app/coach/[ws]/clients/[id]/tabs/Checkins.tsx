import Link from 'next/link'
import { toQuestions, formatAnswer } from '@/lib/app/forms'
import { loadQuestions, loadRequests } from '@/lib/app/form-data'
import { Responses } from '@/components/forms/Responses'
import { OVERDUE_DAYS, REASONS, hoursSince } from '@/lib/app/queue'
import { dayName } from '@/lib/app/checkin-day'
import { EmptyState } from '@/components/PageHeader'
import { label, type Ctx } from './ctx'

type Ck = { id: string; week_start: string; submitted_at: string; checkin_reviews: { reviewed_at: string; acknowledged_at: string | null }[] | { reviewed_at: string; acknowledged_at: string | null } | null
  review_drafts: { updated_at: string }[] | { updated_at: string } | null; client_actions: { completed_at: string | null }[] | null }
const one = <T,>(x: T[] | T | null): T | null => (Array.isArray(x) ? x[0] ?? null : x)
const when = (iso: string, tz: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz })

export async function CheckinsTab({ supabase, ws, id, tz, client }: Ctx) {
  const [checkins, skips, intake] = await Promise.all([
    supabase.from('weekly_checkins').select('id, week_start, submitted_at, checkin_reviews(reviewed_at, acknowledged_at), review_drafts(updated_at), client_actions(completed_at)')
      .eq('client_id', id).order('week_start', { ascending: false }).limit(26),
    supabase.from('checkin_skip_requests').select('id, week_start, reason, status, requested_at').eq('client_id', id).order('week_start', { ascending: false }).limit(10),
    supabase.from('intake_submissions').select('questionnaire_id, submitted_at, intake_answers(question_key, option_key, option_keys, num_value, text_value)').eq('client_id', id).maybeSingle(),
  ])
  const [iq, io] = intake.data ? await Promise.all([
    supabase.from('questionnaire_questions').select('key, prompt, position, kind, required, min_value, max_value, unit').eq('questionnaire_id', intake.data.questionnaire_id),
    supabase.from('questionnaire_options').select('question_key, key, label, position').eq('questionnaire_id', intake.data.questionnaire_id),
  ]) : [null, null]
  const forms = await loadRequests(supabase, ws, { client: id }, 50)
  const formQs = await loadQuestions(supabase, forms.map((f) => f.questionnaire_id))
  const intakeQs = toQuestions(iq?.data ?? [], io?.data ?? [])
  const now = new Date()
  const rows = ((checkins.data ?? []) as unknown as Ck[]).map((c) => {
    const r = one(c.checkin_reviews), d = one(c.review_drafts)
    const acts = c.client_actions ?? []
    const status = r ? (r.acknowledged_at ? 'read' : 'reviewed') : d ? 'draft' : hoursSince(c.submitted_at, now) >= OVERDUE_DAYS * 24 ? 'overdue' : 'pending'
    return { ...c, status, done: acts.filter((a) => a.completed_at).length, total: acts.length }
  })
  const BADGE: Record<string, [string, string]> = { read: ['reviewed', 'Reply read'], reviewed: ['reviewed', 'Replied'], draft: ['draft', 'Draft'], overdue: ['overdue', 'Overdue'], pending: ['pending', 'Pending'] }
  return (
    <div className="tabgrid">
      <section className="card panel tablecard">
        <div className="panelbar"><h2>Check-ins</h2><span className="small muted">Last 26 weeks</span></div>
        {!rows.length ? <EmptyState icon="check" title="No check-ins yet"><p>Their weekly check-in is due every {dayName(client.checkin_day)}.</p></EmptyState> : (
          <table className="dtable">
            <thead><tr><th scope="col">Week of</th><th scope="col">Sent</th><th scope="col">Status</th><th scope="col" className="num">Actions done</th><th scope="col" className="actcell"><span className="sr">Open</span></th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id}>
                <td className="first"><Link href={`/coach/${ws}/review/${c.id}`}><strong id={`w-${c.id}`}>{label(c.week_start)}</strong></Link></td>
                <td data-label="Sent">{when(c.submitted_at, tz)}</td>
                <td data-label="Status"><span className={`sbadge ${BADGE[c.status]![0]}`}>{BADGE[c.status]![1]}</span></td>
                <td data-label="Actions done" className="num">{c.total ? `${c.done}/${c.total}` : '–'}</td>
                <td className="actcell"><Link className={`btn small ${c.status === 'pending' || c.status === 'overdue' || c.status === 'draft' ? '' : 'secondary'}`} href={`/coach/${ws}/review/${c.id}`} aria-describedby={`w-${c.id}`}>
                  {c.status === 'draft' ? 'Finish reply' : c.status === 'pending' || c.status === 'overdue' ? 'Review' : 'Open'}</Link></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <div className="stack">
        <section className="card panel" id="intake">
          <div className="panelbar"><h2>Starting answers</h2>{intake.data ? <span className="small muted">Sent {when(intake.data.submitted_at, tz)}</span> : null}</div>
          {!intake.data ? <p className="panelempty">Not answered yet. They see a prompt on their Today page.</p> : (
            <dl className="qa">{intakeQs.map((q) => {
              const a = intake.data!.intake_answers.find((x) => x.question_key === q.key)
              return <div key={q.key}><dt>{q.prompt}</dt><dd>{formatAnswer(q, a)}</dd></div>
            })}</dl>
          )}
        </section>
        <section className="card panel" id="forms">
          <div className="panelbar"><h2>Forms</h2><Link className="small" href={`/coach/${ws}/forms`}>Send a form</Link></div>
          {forms.length ? <Responses ws={ws} rows={forms} questions={formQs} heading="form" timeZone={tz} /> : <p className="panelempty">None sent yet.</p>}
        </section>
        <section className="card panel">
          <div className="panelbar"><h2>Skip requests</h2></div>
          {!skips.data?.length ? <p className="panelempty">None.</p> : (
            <ul className="rowlist">{skips.data.map((s) => (
              <li key={s.id}><span>Week of {label(s.week_start)} <span className="small muted">· {REASONS[s.reason] ?? s.reason}</span></span>
                <span className={`sbadge ${s.status === 'pending' ? 'attn' : s.status === 'approved' ? 'reviewed' : 'muted'}`}>{s.status === 'pending' ? 'Waiting for you' : s.status[0]!.toUpperCase() + s.status.slice(1)}</span></li>
            ))}</ul>
          )}
          {skips.data?.some((s) => s.status === 'pending') ? <p className="panelfoot"><Link href={`/coach/${ws}/checkins?view=skips`}>Answer skip requests</Link></p> : null}
        </section>
      </div>
    </div>
  )
}
