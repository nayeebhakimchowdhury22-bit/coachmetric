import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadMyClient, uuid } from '@/lib/app/context'
import { formatAnswer } from '@/lib/app/forms'
import { loadQuestions, loadRequests } from '@/lib/app/form-data'
import { SentForm } from './SentForm'

export const dynamic = 'force-dynamic'

// A form the coach made and sent to this client: answer it, or read back what was sent.
export default async function FormToAnswer({ params }: { params: Promise<{ ws: string; request: string }> }) {
  const { ws, request } = await params
  if (!uuid.safeParse(request).success) notFound()
  const { supabase, client, workspace } = await loadMyClient(ws)
  const [r] = await loadRequests(supabase, ws, { id: request, client: client.id })
  if (!r) return (
    <>
      <p className="small"><Link href={`/c/${ws}`}>← Today</Link></p>
      <h1>Form</h1>
      <p className="card notice">This form isn’t here any more. Your coach may have taken it back, so there’s nothing for you to do.</p>
    </>
  )
  const questions = (await loadQuestions(supabase, [r.questionnaire_id])).get(r.questionnaire_id) ?? []
  const name = r.questionnaires?.name ?? 'Form'
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: workspace.time_zone })
  return (
    <>
      <p className="small"><Link href={`/c/${ws}/checkin`}>← Check-in</Link></p>
      <h1>{name}</h1>
      {r.answered_at ? (
        <section className="card">
          <p className="notice" style={{ marginTop: 0 }} role="status">Thanks, your coach has your answers. You sent them on {day(r.answered_at)}.</p>
          <table className="myanswers"><tbody>{questions.map((q) => {
            const a = r.form_answers.find((x) => x.question_key === q.key)
            return a ? <tr key={q.key}><th scope="row">{q.prompt}</th><td>{formatAnswer(q, a)}</td></tr> : null
          })}</tbody></table>
        </section>
      ) : client.archived_at ? <p className="card notice">Your account is paused.</p> : (
        <>
          <p className="muted">Your coach sent you this on {day(r.sent_at)}. Only your coach sees your answers.</p>
          <SentForm ws={ws} request={r.id} name={name} questions={questions} />
        </>
      )}
    </>
  )
}
