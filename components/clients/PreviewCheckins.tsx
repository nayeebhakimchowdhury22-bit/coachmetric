import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { toQuestions, formatAnswer, type StoredAnswer } from '@/lib/app/forms'
import { ReviewWorkspace } from '@/app/coach/[ws]/review/[checkin]/ReviewWorkspace'
import { Icon } from '../Icon'
import { short } from './bits'

type Checkin = {
  id: string; week_start: string; submitted_at: string; questionnaire_id: string
  checkin_answers: StoredAnswer[]
  checkin_reviews: { reviewed_at: string; checkin_review_items: { position: number; body_snapshot: string }[] }[] | { reviewed_at: string; checkin_review_items: { position: number; body_snapshot: string }[] } | null
}

// The client's last two check-ins side by side (answers and the reply each got), and, when one is
// waiting, the reply composer, so a coach can work through "Awaiting feedback" from the list without
// losing their place. Sending moves on to the next client in the same filtered list.
export async function PreviewCheckins({ supabase, ws, clientId, clientName, today, waitingId, next, doneHref, ai = false }: {
  supabase: SupabaseClient; ws: string; clientId: string; clientName: string; today: string; ai?: boolean
  waitingId: string | null // the oldest check-in waiting for a reply
  next: { href: string; name: string } | null; doneHref: string
}) {
  const { data } = await supabase.from('weekly_checkins')
    .select('id, week_start, submitted_at, questionnaire_id, checkin_answers(question_key, option_key, option_keys, num_value), checkin_reviews(reviewed_at, checkin_review_items(position, body_snapshot))')
    .eq('workspace_id', ws).eq('client_id', clientId).order('week_start', { ascending: false }).limit(2)
  const list = (data ?? []) as unknown as Checkin[]
  const qids = [...new Set(list.map((c) => c.questionnaire_id))]
  const [qs, os, composer] = await Promise.all([
    qids.length ? supabase.from('questionnaire_questions').select('questionnaire_id, key, prompt, position, kind, required, min_value, max_value, unit').in('questionnaire_id', qids) : Promise.resolve({ data: [] }),
    qids.length ? supabase.from('questionnaire_options').select('questionnaire_id, question_key, key, label, position').in('questionnaire_id', qids) : Promise.resolve({ data: [] }),
    waitingId ? Promise.all([
      supabase.from('feedback_templates').select('id, grp, body').order('grp'),
      supabase.from('action_templates').select('id, body').eq('active', true).order('position'),
      supabase.from('review_drafts').select('revision, template_ids, actions, steps_target, updated_at').eq('checkin_id', waitingId).maybeSingle(),
      supabase.from('client_targets').select('target').eq('client_id', clientId).eq('metric_key', 'steps').is('ends_on', null).maybeSingle(),
      ai ? supabase.from('review_drafts').select('note').eq('checkin_id', waitingId).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from('checkin_videos').select('id, duration_s, size_bytes, status').eq('checkin_id', waitingId).maybeSingle(),
    ]) : Promise.resolve(null),
  ])
  type Q = { questionnaire_id: string; key: string; prompt: string; position: number; kind: string; required: boolean; min_value: number | null; max_value: number | null; unit: string | null }
  type O = { questionnaire_id: string; question_key: string; key: string; label: string; position: number }
  const formOf = (qid: string) => toQuestions(((qs.data ?? []) as Q[]).filter((q) => q.questionnaire_id === qid), ((os.data ?? []) as O[]).filter((o) => o.questionnaire_id === qid))
  const reviewOf = (c: Checkin) => (Array.isArray(c.checkin_reviews) ? c.checkin_reviews[0] : c.checkin_reviews) ?? null

  return (
    <>
      <section className="pvsec" aria-labelledby="pv-ci">
        <h3 id="pv-ci">Last two check-ins</h3>
        {!list.length ? <p className="small muted">No check-ins yet.</p> : (
          <div className="pvcis">
            {list.map((c) => {
              const form = formOf(c.questionnaire_id)
              const rv = reviewOf(c)
              return (
                <article key={c.id} className="pvci" aria-label={`Check-in for the week of ${short(c.week_start)}`}>
                  <header>
                    <strong>Week of {short(c.week_start)}</strong>
                    {rv ? <span className="sbadge reviewed">Replied {short(rv.reviewed_at.slice(0, 10))}</span>
                      : <span className="sbadge pending">Awaiting feedback</span>}
                  </header>
                  <dl className="pvanswers">
                    {form.map((q) => (
                      <div key={q.key}><dt>{q.prompt}</dt><dd>{formatAnswer(q, c.checkin_answers.find((a) => a.question_key === q.key))}</dd></div>
                    ))}
                  </dl>
                  {rv?.checkin_review_items.length ? (
                    <div className="pvreply"><span className="small muted">Your reply</span>
                      <ul>{[...rv.checkin_review_items].sort((a, b) => a.position - b.position).map((i) => <li key={i.position}>{i.body_snapshot}</li>)}</ul></div>
                  ) : null}
                  <Link className="small" href={`/coach/${ws}/review/${c.id}`}>Open full check-in <Icon name="arrowRight" size={12} /></Link>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {waitingId && composer ? (
        <section className="pvsec pvcompose" aria-label="Reply to this check-in">
          <p className="small muted">Your reply is visible to {clientName.split(/\s+/)[0]}. Drafts save as you go.</p>
          <ReviewWorkspace ws={ws} checkinId={waitingId} clientName={clientName} templates={composer[0].data ?? []} actionTemplates={composer[1].data ?? []}
            draft={(composer[2].data ? { ...composer[2].data, note: (composer[4].data as { note: string | null } | null)?.note ?? null } : null) as Parameters<typeof ReviewWorkspace>[0]['draft']} today={today}
            currentSteps={composer[3].data ? Number(composer[3].data.target) : null} next={next} key={waitingId} doneHref={doneHref} nextLabel="client"
            ai={ai ? { clientId } : undefined} video={(() => {
              const v = composer[5].data as { id: string; duration_s: number; size_bytes: number; status: string } | null
              return v?.status === 'ready' ? { id: v.id, duration_s: v.duration_s, size_bytes: Number(v.size_bytes) } : null
            })()} />
        </section>
      ) : null}
    </>
  )
}
