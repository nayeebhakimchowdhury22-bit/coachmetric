'use client'
import { useRouter } from 'next/navigation'
import { PasswordForm } from '@/components/PasswordForm'

export function CreatePassword({ email }: { email: string }) {
  const router = useRouter()
  return <PasswordForm email={email} onDone={() => router.replace('/home')} />
}
