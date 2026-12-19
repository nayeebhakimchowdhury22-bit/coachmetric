import { loadMyClient } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { acknowledgeFeedback } from '@/app/actions/client'
import { CheckinForm } from './CheckinForm'
import { SkipForm } from './SkipForm'
import { toQuestions, formatAnswer } from '@/lib/app/forms'
import { ActionTicks } from '@/components/ActionTicks'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function ClientCheckin({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, today, client, workspace } = await loadMyClient(ws)
  const lastWeek = addDays(weekStart(today), -7)

  const { data: active } = await supabase.rpc('active_checkin_form', { ws })
  const q = { id: active as string }
  const thisWeek = weekStart(today)
  const [questions, options, history, skips, coaches] = await Promise.all([
    supabase.from('questionnaire_questions').select('questionnaire_id, key, prompt, position, kind, required, min_value, max_value, unit').order('position').limit(500),
    supabase.from('questionnaire_options').select('question_key, key, label, position, questionnaire_id').order('position').limit(2000),
    supabase.from('weekly_checkins')
      .select('id, week_start, questionnaire_id, checkin_answers(question_key, option_key, option_keys, num_value), checkin_reviews(reviewer_id, reviewed_at, acknowledged_at, checkin_review_items(position, body_snapshot)), client_actions(id, body_snapshot, due_on, completed_at)')
      .eq('client_id', client.id).order('week_start', { ascending: false }).limit(8),
    supabase.from('checkin_skip_requests').select('id, week_start, status, reason').eq('client_id', client.id).gte('week_start', lastWeek),
    // Replies name the coach who wrote them (CM19), including a coach who has since left.
    supabase.rpc('coach_names', { ws }),
  ])
  const coachName = (mid: string) => (coaches.data as { membership_id: string; display_name: string }[] | null)?.find((c) => c.membership_id === mid)?.display_name ?? 'Your coach'
  if (questions.error || history.error) throw new Error('load_failed')

  // Every form version this client has used, so old check-ins show the questions they answered.
  const formOf = (qid: string) => toQuestions((questions.data ?? []).filter((x) => x.questionnaire_id === qid), (options.data ?? []).filter((o) => o.questionnaire_id === qid))
  const form = formOf(q.id)
  const submitted = history.data?.some((h) => h.week_start === lastWeek)
  const skippedLast = skips.data?.some((x) => x.week_start === lastWeek && x.status === 'approved')
  const skipWeeks = [
    ...(!submitted ? [{ value: lastWeek, label: `Week of ${label(lastWeek)} (last week)` }] : []),
    { value: thisWeek, label: `Week of ${label(thisWeek)} (this week)` },
  ]

  return (
    <>
      <h1>Weekly check-in</h1>
      {client.archived_at ? <p className="card notice">Check-ins are paused for your account.</p>
        : submitted ? <p className="card notice">Last week's check-in is done. The next one opens on Monday.</p>
        : skippedLast ? <p className="card notice">Your coach agreed you can skip last week's check-in. The next one opens on Monday.</p>
        : <CheckinForm ws={ws} week={lastWeek} weekLabel={label(lastWeek)} questions={form} />}
      {!client.archived_at ? <SkipForm ws={ws} weeks={skipWeeks} requests={skips.data ?? []} /> : null}

      <h2>Past check-ins</h2>
      {!history.data?.length ? <p className="empty">Your check-ins and your coach's feedback will appear here.</p> : null}
      {history.data?.map((h) => {
        const review = Array.isArray(h.checkin_reviews) ? h.checkin_reviews[0] : h.checkin_reviews
        return (
          <div className="card" key={h.id}>
            <div className="spread">
              <strong>Week of {label(h.week_start)}</strong>
              {review ? <span className="pill">Feedback</span> : <span className="pill grey">Waiting for coach</span>}
            </div>
            {review ? (
              <>
                <p className="small muted feedfrom">From {coachName(review.reviewer_id)}, {new Date(review.reviewed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: workspace.time_zone })}</p>
                <ul>{[...(review.checkin_review_items ?? [])].sort((a, b) => a.position - b.position).map((i) => <li key={i.position}>{i.body_snapshot}</li>)}</ul>
                {h.client_actions?.length ? (
                  <>
                    <h3 className="small" style={{ margin: '8px 0 0' }}>Actions</h3>
                    <ActionTicks ws={ws} items={[...h.client_actions].sort((a, b) => a.due_on.localeCompare(b.due_on))} today={today} readOnly={!!client.archived_at} />
                  </>
                ) : null}
                {!review.acknowledged_at ? (
                  <form action={acknowledgeFeedback.bind(null, ws, h.id)}><button className="btn small" type="submit">Got it</button></form>
                ) : null}
              </>
            ) : null}
            <details>
              <summary>Your answers</summary>
              <table><tbody>
                {formOf(h.questionnaire_id).map((x) => { const a = h.checkin_answers.find((y) => y.question_key === x.key); return a ? <tr key={x.key}><th scope="row">{x.prompt}</th><td>{formatAnswer(x, a)}</td></tr> : null })}
              </tbody></table>
            </details>
          </div>
        )
      })}
    </>
  )
}
