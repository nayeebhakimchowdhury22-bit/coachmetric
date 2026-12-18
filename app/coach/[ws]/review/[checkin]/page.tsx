import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCoach, uuid } from '@/lib/app/context'
import { addDays } from '@/lib/domain/dates'
import { formatMetric } from '@/lib/domain/units'
import { FeedbackPicker } from './FeedbackPicker'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function Review({ params }: { params: Promise<{ ws: string; checkin: string }> }) {
  const { ws, checkin } = await params
  if (!uuid.safeParse(checkin).success) notFound()
  const { supabase, workspace } = await loadCoach(ws)
  const { data: c } = await supabase.from('weekly_checkins')
    .select('id, client_id, week_start, questionnaire_id, client_profiles(display_name), checkin_answers(question_key, option_key), checkin_reviews(reviewed_at, checkin_review_items(position, body_snapshot))')
    .eq('workspace_id', ws).eq('id', checkin).maybeSingle()
  if (!c) notFound()
  const [questions, options, templates, week, settings] = await Promise.all([
    supabase.from('questionnaire_questions').select('key, prompt, position').eq('questionnaire_id', c.questionnaire_id).order('position'),
    supabase.from('questionnaire_options').select('question_key, key, label').eq('questionnaire_id', c.questionnaire_id),
    supabase.from('feedback_templates').select('id, grp, body').order('grp'),
    supabase.rpc('metric_weekly', { client: c.client_id, from_week: c.week_start, to_week: c.week_start }),
    supabase.from('client_metric_settings').select('enabled').eq('client_id', c.client_id).eq('metric_key', 'weight').maybeSingle(),
  ])
  const ans = (k: string) => { const a = c.checkin_answers.find((x) => x.question_key === k); return options.data?.find((o) => o.question_key === k && o.key === a?.option_key)?.label ?? '–' }
  const review = Array.isArray(c.checkin_reviews) ? c.checkin_reviews[0] : c.checkin_reviews
  const name = (c.client_profiles as unknown as { display_name: string }).display_name
  const NAMES: Record<string, string> = { steps: 'Steps', sleep_hours: 'Sleep', energy: 'Energy', hunger: 'Hunger', weight: 'Body weight' }
  const rows = ((week.data ?? []) as { metric_key: string; days_recorded: number; mean: number | null }[])
    .filter((r) => r.days_recorded > 0 && (r.metric_key !== 'weight' || settings.data?.enabled))

  return (
    <>
      <p className="small"><Link href={`/coach/${ws}/clients/${c.client_id}`}>← {name}</Link></p>
      <h1>{name}</h1>
      <p>Week of {label(c.week_start)} to {label(addDays(c.week_start, 6))}</p>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Answers</h2>
        <table><tbody>{questions.data?.map((q) => <tr key={q.key}><th scope="row">{q.prompt}</th><td>{ans(q.key)}</td></tr>)}</tbody></table>
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>That week's numbers</h2>
        {!rows.length ? <p className="empty">Nothing recorded that week.</p> : (
          <table><tbody>{rows.map((r) => (
            <tr key={r.metric_key}><th scope="row">{NAMES[r.metric_key]}</th><td className="num">{formatMetric(r.metric_key, r.mean === null ? null : Number(r.mean), workspace.units)} <span className="small muted">({r.days_recorded}/7 days)</span></td></tr>
          ))}</tbody></table>
        )}
      </section>
      {review ? (
        <section className="card notice">
          <h2 style={{ marginTop: 0 }}>Feedback sent</h2>
          <ul>{[...review.checkin_review_items].sort((a, b) => a.position - b.position).map((i) => <li key={i.position}>{i.body_snapshot}</li>)}</ul>
        </section>
      ) : <FeedbackPicker ws={ws} checkinId={c.id} templates={templates.data ?? []} />}
    </>
  )
}
