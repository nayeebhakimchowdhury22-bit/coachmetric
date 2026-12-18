'use client'
import { useState, useTransition } from 'react'
import { submitCheckin } from '@/app/actions/client'

type Q = { key: string; prompt: string; options: { key: string; label: string }[] }

export function CheckinForm({ ws, week, weekLabel, questions }: { ws: string; week: string; weekLabel: string; questions: Q[] }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()
  if (done) return <p className="card notice" role="status">Thanks. Your check-in is with your coach.</p>
  const missing = questions.filter((q) => !answers[q.key]).length
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault(); setMsg(null)
      if (missing) return setMsg(`Please answer every question (${missing} left).`)
      start(async () => {
        try {
          const r = await submitCheckin(ws, week, answers)
          if (r.ok) setDone(true); else setMsg(r.error ?? null)
        } catch { setMsg("We couldn't send it. Check your connection and press Send again. Your answers are still here.") }
      })
    }}>
      <h2 style={{ marginTop: 0 }}>Week of {weekLabel}</h2>
      {questions.map((q) => (
        <fieldset className="choices" key={q.key}>
          <legend>{q.prompt}</legend>
          {q.options.map((o) => (
            <label key={o.key}>
              <input type="radio" name={q.key} value={o.key} checked={answers[q.key] === o.key}
                onChange={() => setAnswers((a) => ({ ...a, [q.key]: o.key }))} />
              <span>{o.label}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <p role="alert">{msg}</p>
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send to my coach'}</button>
    </form>
  )
}
