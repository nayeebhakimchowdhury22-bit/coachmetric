import { formatAnswer, type FormQuestion } from '@/lib/app/forms'
import type { SentRequest } from '@/lib/app/form-data'
import { Withdraw } from './FormActions'

// Forms sent to clients with their answers. `heading` is what tells the rows apart: the client on a form's page, the
// form on a client's page.
export function Responses({ ws, rows, questions, heading, timeZone }: {
  ws: string; rows: SentRequest[]; questions: Map<string, FormQuestion[]>; heading: 'client' | 'form'; timeZone: string
}) {
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone })
  return (
    <ul className="responses">{rows.map((r) => {
      const who = r.client_profiles?.display_name ?? 'Client'
      const title = heading === 'client' ? who : r.questionnaires?.name ?? 'Form'
      return (
        <li key={r.id}>
          {r.answered_at ? (
            <details>
              <summary><strong>{title}</strong> <span className="small muted">Answered {day(r.answered_at)}</span></summary>
              <dl className="qa">{(questions.get(r.questionnaire_id) ?? []).map((q) => (
                <div key={q.key}><dt>{q.prompt}</dt><dd>{formatAnswer(q, r.form_answers.find((x) => x.question_key === q.key))}</dd></div>
              ))}</dl>
            </details>
          ) : (
            <div className="respwait"><strong>{title}</strong> <span className="small muted">Sent {day(r.sent_at)}, not answered yet</span> <Withdraw ws={ws} request={r.id} name={who} /></div>
          )}
        </li>
      )
    })}</ul>
  )
}
