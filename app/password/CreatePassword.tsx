'use client'
import { useRouter } from 'next/navigation'
import { PasswordForm } from '@/components/PasswordForm'

export function CreatePassword(props: { email: string; needsAuthenticator: boolean }) {
  const router = useRouter()
  return <PasswordForm {...props} onDone={() => router.replace('/home')} />
}
