'use client'
import { useState } from 'react'
import { submitCheckin } from '@/app/actions/client'
import { AnswerForm } from '@/components/AnswerForm'
import type { FormQuestion } from '@/lib/app/forms'

export function CheckinForm({ ws, week, weekLabel, questions }: { ws: string; week: string; weekLabel: string; questions: FormQuestion[] }) {
  const [done, setDone] = useState(false)
  if (done) return <p className="card notice" role="status">Thanks. Your check-in is with your coach.</p>
  return <AnswerForm title={`Week of ${weekLabel}`} questions={questions} button="Send to my coach" send={(a) => submitCheckin(ws, week, a)} onSent={() => setDone(true)} />
}
