'use client'
import { useState, useTransition } from 'react'
import { CheckinField } from '@/components/CheckinFields'
import { answered, fillProblem, type AnswerValue, type FormQuestion } from '@/lib/app/forms'

// A form a client fills in: the weekly check-in, the starting questions, or one their coach made. Answers stay on
// screen if sending fails.
export function AnswerForm({ title, questions, button, send, onSent }: {
  title: string; questions: FormQuestion[]; button: string
  send: (answers: Record<string, AnswerValue>) => Promise<{ ok: boolean; error?: string }>; onSent: () => void
}) {
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const progress = Math.round((questions.filter((q) => answered(answers[q.key])).length / Math.max(questions.length, 1)) * 100)
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      const bad = fillProblem(questions, answers)
      if (bad) return setMsg(bad)
      start(async () => {
        try {
          // A box left with only spaces in it counts as not answered.
          const r = await send(Object.fromEntries(Object.entries(answers).filter(([, v]) => answered(v))))
          if (r.ok) onSent(); else setMsg(r.error ?? null)
        } catch { setMsg("We couldn't send it. Check your connection and press Send again. Your answers are still here.") }
      })
    }}>
      <div className="spread"><h2 style={{ margin: 0 }}>{title}</h2><span className="pill grey">{progress}% done</span></div>
      <div className="formbar" aria-hidden="true"><i style={{ width: `${progress}%` }} /></div>
      {questions.map((q) => (
        <CheckinField key={q.key} q={q} value={answers[q.key]}
          onChange={(v) => setAnswers((a) => { const n = { ...a }; if (v === undefined) delete n[q.key]; else n[q.key] = v; return n })} />
      ))}
      <p role="alert">{msg}</p>
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Sending…' : button}</button>
    </form>
  )
}
