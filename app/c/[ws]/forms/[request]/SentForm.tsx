'use client'
import { useRouter } from 'next/navigation'
import { submitCustomForm } from '@/app/actions/client'
import { AnswerForm } from '@/components/AnswerForm'
import type { FormQuestion } from '@/lib/app/forms'

export function SentForm({ ws, request, name, questions }: { ws: string; request: string; name: string; questions: FormQuestion[] }) {
  const router = useRouter()
  // The page then shows the answers read back, with a thank you.
  return <AnswerForm title={name} questions={questions} button="Send to my coach" send={(a) => submitCustomForm(ws, request, a)} onSent={() => router.refresh()} />
}
