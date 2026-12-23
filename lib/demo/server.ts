import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { openSlots } from './slots'

// Public key, no session: the database lets the booking functions run only with the job token.
export function demoDb() {
  const e = env()
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
}

// The times on offer now, or null when bookings can't be taken (not configured, or the database can't be reached).
export async function demoSlots(): Promise<string[] | null> {
  const secret = env().CRON_SECRET
  if (!secret) return null
  const { data, error } = await demoDb().rpc('demo_taken', { token: secret })
  if (error) { console.error('demo times failed', { code: error.code }); return null }
  return openSlots(new Date(), secret, data as string[])
}
