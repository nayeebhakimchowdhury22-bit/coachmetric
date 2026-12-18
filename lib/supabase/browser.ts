'use client'
import { createBrowserClient } from '@supabase/ssr'

// Used only for MFA enrolment, which must run in the browser. Uses the public key.
export function browserClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!)
}
