import { loadMyClient } from '@/lib/app/context'
import { addDays, weekStart } from '@/lib/domain/dates'
import { dayName, dueDate, joinedBy, openWeek } from '@/lib/app/checkin-day'
import { acknowledgeFeedback } from '@/app/actions/client'
import { CheckinForm } from './CheckinForm'
import { SkipForm } from './SkipForm'
import { toQuestions, formatAnswer } from '@/lib/app/forms'
import { loadRequests } from '@/lib/app/form-data'
import { ActionTicks } from '@/components/ActionTicks'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { CheckinLead, WeekFold } from '@/components/client/Fold'
import { TaskRow } from '@/components/client/TaskRow'
import { Icon } from '@/components/Icon'
import { loadDailyCheckin } from '@/lib/app/daily-checkin'
import { VideoPlayer } from '@/components/video/VideoPlayer'
import { clock } from '@/lib/app/video'

export const dynamic = 'force-dynamic'

const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function ClientCheckin({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ reply?: string }> }) {
  const { ws } = await params
  const { reply } = await searchParams
  const { supabase, today, client, workspace } = await loadMyClient(ws)
  const lastWeek = addDays(weekStart(today), -7)
  // The check-in open now: last week's, or this week's on a Sunday for clients whose check-in day is Sunday.
  const day = client.checkin_day as number
  const open = openWeek(today, day)

  const { data: active } = await supabase.rpc('active_checkin_form', { ws })
  const q = { id: active as string }
  const thisWeek = weekStart(today)
  const [questions, options, history, skips, coaches, daily] = await Promise.all([
    supabase.from('questionnaire_questions').select('questionnaire_id, key, prompt, position, kind, required, min_value, max_value, unit').order('position').limit(500),
    supabase.from('questionnaire_options').select('question_key, key, label, position, questionnaire_id').order('position').limit(2000),
    supabase.from('weekly_checkins')
      .select('id, week_start, questionnaire_id, checkin_answers(question_key, option_key, option_keys, num_value, text_value), checkin_reviews(reviewer_id, reviewed_at, acknowledged_at, checkin_review_items(position, body_snapshot)), client_actions(id, body_snapshot, due_on, completed_at)')
      .eq('client_id', client.id).order('week_start', { ascending: false }).limit(8),
    supabase.from('checkin_skip_requests').select('id, week_start, status, reason').eq('client_id', client.id).gte('week_start', lastWeek),
    // Replies name the coach who wrote them (CM19), including a coach who has since left.
    supabase.rpc('coach_names', { ws }),
    loadDailyCheckin(supabase, ws, client.id, workspace.units, today, today, workspace.nutrition_on),
  ])
  // A personal note the coach wrote on a reply (when the coach uses notes). Read on its own so nothing else on
  // this page depends on it.
  const { data: noteRows } = await supabase.from('checkin_reviews').select('checkin_id, note').not('note', 'is', null).limit(50).then((r) => r, () => ({ data: null }))
  // Videos from the coach on sent replies (the database shows a client nothing else).
  const { data: videoRows } = await supabase.from('checkin_videos').select('id, checkin_id, duration_s').eq('client_id', client.id).limit(50).then((r) => r, () => ({ data: null }))
  const videoFor = (id: string) => (videoRows as { id: string; checkin_id: string; duration_s: number }[] | null)?.find((v) => v.checkin_id === id) ?? null
  const noteFor = (id: string) => (noteRows as { checkin_id: string; note: string }[] | null)?.find((n) => n.checkin_id === id)?.note ?? null
  const coachName = (mid: string) => (coaches.data as { membership_id: string; display_name: string }[] | null)?.find((c) => c.membership_id === mid)?.display_name ?? 'Your coach'
  const [forms, { data: intakeSent }] = await Promise.all([
    loadRequests(supabase, ws, { client: client.id }, 10),
    supabase.from('intake_submissions').select('file_ids').eq('client_id', client.id).maybeSingle(),
  ])
  const docs = intakeSent?.file_ids?.length ?? 0
  if (questions.error || history.error) throw new Error('load_failed')

  // Every form version this client has used, so old check-ins show the questions they answered.
  const formOf = (qid: string) => toQuestions((questions.data ?? []).filter((x) => x.questionnaire_id === qid), (options.data ?? []).filter((o) => o.questionnaire_id === qid))
  const form = formOf(q.id)
  const sentFor = (w: string) => !!history.data?.some((h) => h.week_start === w)
  const submitted = sentFor(open)
  const skippedOpen = skips.data?.some((x) => x.week_start === open && x.status === 'approved')
  // Someone who has just joined owes nothing for the weeks before: their first check-in covers the week they joined.
  const isNew = !joinedBy(client.joined, open)
  const skipWeeks = [
    ...(!sentFor(lastWeek) && joinedBy(client.joined, lastWeek) ? [{ value: lastWeek, label: `Week of ${label(lastWeek)} (last week)` }] : []),
    ...(!sentFor(thisWeek) ? [{ value: thisWeek, label: `Week of ${label(thisWeek)} (this week)` }] : []),
  ]

  const sentOn = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: workspace.time_zone })
  const dueLabel = (w: string) => new Date(dueDate(w, day) + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })

  // The newest reply is open on a phone; older weeks are dated rows.
  const latest = history.data?.find((h) => (Array.isArray(h.checkin_reviews) ? h.checkin_reviews.length : h.checkin_reviews))?.id ?? history.data?.[0]?.id
  // Opened from the coach's note on Today: that reply comes first on a phone, ahead of the next form.
  const reading = !!reply && !!history.data?.some((h) => h.id === reply && (Array.isArray(h.checkin_reviews) ? h.checkin_reviews.length : h.checkin_reviews))
  const dayText = `Your check-in day is ${dayName(day)}. This one ${dueDate(open, day) < today ? 'was due on' : 'is due'} ${dueDate(open, day) === today ? 'today' : dueLabel(open)}.`
  const now = daily.strip[daily.strip.length - 1]!
  const state = (icon: Parameters<typeof Icon>[0]['name'], text: string) => (
    <div className="card notice checkstate"><span className="ci" aria-hidden="true"><Icon name={icon} size={20} /></span><p>{text}</p></div>
  )
  return (
    <>
      <PageHeader title="Check-in" sub="Log a little every day, and answer your coach's questions once a week." />
      <div className={`cols2 ckpage${reading ? ' reading' : ''}`}>
      <div>
      {!client.archived_at && now.of ? (
        <div className="tasklist" style={{ marginBottom: 14 }}>
          <TaskRow href={`/c/${ws}?log=all#daily`} icon={now.state === 'all' ? 'checkCircle' : 'activity'} tone={now.state === 'all' ? 'em' : undefined}
            title={now.state === 'all' ? 'Daily log done' : 'Daily log'}
            sub={now.state === 'all' ? 'Everything is logged for today.' : `${now.logged} of ${now.of} logged today. Tap to fill in the rest.`} />
        </div>
      ) : null}
      <h2 className="sectitle">Weekly check-in</h2>
      {client.archived_at ? <p className="card notice">Check-ins are paused for your account.</p>
        : submitted ? state('checkCircle', `Your check-in for the week of ${label(open)} is done. The next one is due on ${dueLabel(addDays(open, 7))}.`)
        : skippedOpen ? state('calendar', `Your coach agreed you can skip the week of ${label(open)}. The next check-in is due on ${dueLabel(addDays(open, 7))}.`)
        : isNew ? state('calendar', `Your check-in day is ${dayName(day)}. Your first check-in is due on ${dueLabel(addDays(open, 7))}, for the week of ${label(addDays(open, 7))}.`)
        : <CheckinLead title={`Week of ${label(open)}`} late={dueDate(open, day) < today} due={dayText}>
            <p className="small muted ckdue dk-only">{dayText}</p>
            <CheckinForm ws={ws} week={open} weekLabel={label(open)} questions={form} />
          </CheckinLead>}
      {!client.archived_at ? <SkipForm ws={ws} weeks={skipWeeks} requests={skips.data ?? []} /> : null}
      {forms.length || docs ? (
        <>
          <h2 className="sectitle">Forms and documents</h2>
          <div className="tasklist" style={{ marginBottom: 14 }}>
            {forms.map((f) => (
              <TaskRow key={f.id} href={`/c/${ws}/forms/${f.id}`} icon={f.answered_at ? 'checkCircle' : 'clipboard'} tone={f.answered_at ? undefined : 'em'} title={f.questionnaires?.name ?? 'Form'}
                sub={f.answered_at ? `You answered this on ${sentOn(f.answered_at)}.` : `Sent ${sentOn(f.sent_at)}. Tap to answer.`} />
            ))}
            {docs ? <TaskRow href={`/c/${ws}/intake`} icon="paperclip" title={docs === 1 ? 'A document from your coach' : 'Documents from your coach'} sub="Tap to download." /> : null}
          </div>
        </>
      ) : null}
      </div>

      <div>
      <h2 className="sectitle">Past check-ins</h2>
      {!history.data?.length ? <div className="card"><EmptyState icon="clipboard" title="No check-ins yet">Your check-ins and your coach's feedback will appear here.</EmptyState></div> : null}
      {history.data?.map((h) => {
        const review = Array.isArray(h.checkin_reviews) ? h.checkin_reviews[0] : h.checkin_reviews
        return (
          <WeekFold key={h.id} title={`Week of ${label(h.week_start)}`} status={review ? 'Feedback' : 'Waiting for coach'} lead={reading && h.id === reply} startOpen={reading ? h.id === reply : h.id === latest || (!!review && !review.acknowledged_at)}>
            <div className="spread dk-only">
              <strong>Week of {label(h.week_start)}</strong>
              {review ? <span className="sbadge reviewed">Feedback</span> : <span className="sbadge pending">Waiting for coach</span>}
            </div>
            {review ? (
              <>
                <p className="small muted feedfrom" style={{ margin: '4px 0 0' }}>From {coachName(review.reviewer_id)}, {new Date(review.reviewed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: workspace.time_zone })}</p>
                {videoFor(h.id) ? (
                  <div className="vidreply">
                    <VideoPlayer ws={ws} videoId={videoFor(h.id)!.id} label={`Video from ${coachName(review.reviewer_id)}, week of ${label(h.week_start)}`} />
                    <p className="small muted vidmeta"><Icon name="video" size={14} /> Video from your coach · {clock(videoFor(h.id)!.duration_s)}</p>
                  </div>
                ) : null}
                {noteFor(h.id) ? <p className="fnote" style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{noteFor(h.id)}</p> : null}
                <ul className="fbody">{[...(review.checkin_review_items ?? [])].sort((a, b) => a.position - b.position).map((i) => <li key={i.position}>{i.body_snapshot}</li>)}</ul>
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
              <table className="myanswers"><tbody>
                {formOf(h.questionnaire_id).map((x) => { const a = h.checkin_answers.find((y) => y.question_key === x.key); return a ? <tr key={x.key}><th scope="row">{x.prompt}</th><td>{formatAnswer(x, a)}</td></tr> : null })}
              </tbody></table>
            </details>
          </WeekFold>
        )
      })}
      </div>
      </div>
    </>
  )
}
