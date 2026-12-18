'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { submitIntake } from '@/app/actions/client'
import { CheckinField } from '@/components/CheckinFields'
import { answered, type AnswerValue, type FormQuestion } from '@/lib/app/forms'

export function IntakeForm({ ws, name, questions }: { ws: string; name: string; questions: FormQuestion[] }) {
  const router = useRouter()
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const missing = questions.filter((q) => q.required && !answered(answers[q.key])).length
  const progress = Math.round((questions.filter((q) => answered(answers[q.key])).length / Math.max(questions.length, 1)) * 100)
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      if (missing) return setMsg(`Please answer every question that isn't optional (${missing} left).`)
      const out = questions.find((q) => q.kind === 'number' && typeof answers[q.key] === 'number' && ((answers[q.key] as number) < (q.min ?? -Infinity) || (answers[q.key] as number) > (q.max ?? Infinity)))
      if (out) return setMsg(`"${out.prompt}" needs a number between ${out.min} and ${out.max}.`)
      start(async () => {
        try {
          const r = await submitIntake(ws, answers)
          if (!r.ok) return setMsg(r.error ?? null)
          router.push(`/c/${ws}?intake=done`)
        } catch { setMsg("We couldn't send it. Check your connection and press Send again. Your answers are still here.") }
      })
    }}>
      <div className="spread"><h2 style={{ margin: 0 }}>{name}</h2><span className="pill grey">{progress}% done</span></div>
      <div className="formbar" aria-hidden="true"><i style={{ width: `${progress}%` }} /></div>
      {questions.map((q) => (
        <CheckinField key={q.key} q={q} value={answers[q.key]}
          onChange={(v) => setAnswers((a) => { const n = { ...a }; if (v === undefined) delete n[q.key]; else n[q.key] = v; return n })} />
      ))}
      <p role="alert">{msg}</p>
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send my answers'}</button>
    </form>
  )
}
