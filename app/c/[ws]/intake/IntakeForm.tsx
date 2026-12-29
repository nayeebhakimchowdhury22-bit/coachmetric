'use client'
import { useRouter } from 'next/navigation'
import { submitIntake } from '@/app/actions/client'
import { AnswerForm } from '@/components/AnswerForm'
import type { FormQuestion } from '@/lib/app/forms'

export function IntakeForm({ ws, name, questions }: { ws: string; name: string; questions: FormQuestion[] }) {
  const router = useRouter()
  return <AnswerForm title={name} questions={questions} button="Send my answers" send={(a) => submitIntake(ws, a)} onSent={() => router.push(`/c/${ws}?intake=done`)} />
}
