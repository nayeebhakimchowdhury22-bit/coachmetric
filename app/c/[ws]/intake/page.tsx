import Link from 'next/link'
import { loadMyClient } from '@/lib/app/context'
import { toQuestions, formatAnswer } from '@/lib/app/forms'
import { IntakeForm } from './IntakeForm'

export const dynamic = 'force-dynamic'

export default async function Intake({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const { supabase, client } = await loadMyClient(ws)
  const { data: sent } = await supabase.from('intake_submissions').select('id, questionnaire_id, submitted_at, intake_answers(question_key, option_key, option_keys, num_value)').eq('client_id', client.id).maybeSingle()
  const formId = sent?.questionnaire_id ?? ((await supabase.rpc('active_intake_form', { ws })).data as string)
  const [form, qs, os] = await Promise.all([
    supabase.from('questionnaires').select('name').eq('id', formId).maybeSingle(),
    supabase.from('questionnaire_questions').select('key, prompt, position, kind, required, min_value, max_value, unit').eq('questionnaire_id', formId),
    supabase.from('questionnaire_options').select('question_key, key, label, position').eq('questionnaire_id', formId),
  ])
  const questions = toQuestions(qs.data ?? [], os.data ?? [])
  return (
    <>
      <p className="small"><Link href={`/c/${ws}`}>← Today</Link></p>
      <h1>Getting started</h1>
      {sent ? (
        <section className="card">
          <p className="notice" style={{ marginTop: 0 }}>Thanks, your coach has these. Ask them if anything changes.</p>
          <table><tbody>{questions.map((q) => {
            const a = sent.intake_answers.find((x) => x.question_key === q.key)
            return a ? <tr key={q.key}><th scope="row">{q.prompt}</th><td>{formatAnswer(q, a)}</td></tr> : null
          })}</tbody></table>
        </section>
      ) : client.archived_at ? <p className="card notice">Your account is paused.</p> : (
        <>
          <p className="muted">A few quick questions so your coach can set things up for you. It takes about two minutes, and you only do it once.</p>
          <IntakeForm ws={ws} name={form.data?.name ?? 'Getting started'} questions={questions} />
        </>
      )}
    </>
  )
}
