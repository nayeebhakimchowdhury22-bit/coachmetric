import { loadMyClient } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { acknowledgeFeedback } from '@/app/actions/client'
import { CheckinForm } from './CheckinForm'
import { SkipForm } from './SkipForm'
import { ActionTicks } from '@/components/ActionTicks'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function ClientCheckin({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, today, client } = await loadMyClient(ws)
  const lastWeek = addDays(weekStart(today), -7)

  const { data: q } = await supabase.from('questionnaires').select('id').order('version', { ascending: false }).limit(1).single()
  const thisWeek = weekStart(today)
  const [questions, options, history, skips] = await Promise.all([
    supabase.from('questionnaire_questions').select('key, prompt, position').eq('questionnaire_id', q!.id).order('position'),
    supabase.from('questionnaire_options').select('question_key, key, label, position, questionnaire_id').order('position'),
    supabase.from('weekly_checkins')
      .select('id, week_start, questionnaire_id, checkin_answers(question_key, option_key), checkin_reviews(reviewed_at, acknowledged_at, checkin_review_items(position, body_snapshot)), client_actions(id, body_snapshot, due_on, completed_at)')
      .eq('client_id', client.id).order('week_start', { ascending: false }).limit(8),
    supabase.from('checkin_skip_requests').select('id, week_start, status, reason').eq('client_id', client.id).gte('week_start', lastWeek),
  ])
  if (questions.error || history.error) throw new Error('load_failed')

  const opt = (qid: string, qk: string, ok: string) => options.data?.find((o) => o.questionnaire_id === qid && o.question_key === qk && o.key === ok)?.label ?? ok
  const prompt = (k: string) => questions.data?.find((x) => x.key === k)?.prompt ?? k
  const submitted = history.data?.some((h) => h.week_start === lastWeek)
  const skippedLast = skips.data?.some((x) => x.week_start === lastWeek && x.status === 'approved')
  const skipWeeks = [
    ...(!submitted ? [{ value: lastWeek, label: `Week of ${label(lastWeek)} (last week)` }] : []),
    { value: thisWeek, label: `Week of ${label(thisWeek)} (this week)` },
  ]
  const form = (questions.data ?? []).map((x) => ({
    key: x.key, prompt: x.prompt,
    options: (options.data ?? []).filter((o) => o.questionnaire_id === q!.id && o.question_key === x.key).map((o) => ({ key: o.key, label: o.label })),
  }))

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
                {h.checkin_answers.map((a) => <tr key={a.question_key}><th scope="row">{prompt(a.question_key)}</th><td>{opt(h.questionnaire_id, a.question_key, a.option_key)}</td></tr>)}
              </tbody></table>
            </details>
          </div>
        )
      })}
    </>
  )
}
