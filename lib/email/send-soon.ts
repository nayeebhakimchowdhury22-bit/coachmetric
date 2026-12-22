import 'server-only'
import { after } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { runEmailJob } from './job'

// Sends what a server action has just queued, once its response has gone back, so nobody waits for the email.
// A message is held for 25 seconds in the database, in case the other person is already reading it; `waitMs` outlasts that.
// If this never runs or fails, the 15-minute job picks the email up. It never affects the action itself.
export const MESSAGE_WAIT_MS = 27_000

export function sendEmailsSoon(waitMs = 0) {
  const e = env()
  const token = e.CRON_SECRET
  if (!token || !e.RESEND_API_KEY || !e.EMAIL_FROM) return
  after(async () => {
    try {
      if (waitMs) await new Promise((r) => setTimeout(r, waitMs))
      const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
      const s = await runEmailJob({
        rpc: async (fn, args) => await db.rpc(fn, args), token, origin: e.APP_ORIGIN, apiKey: e.RESEND_API_KEY, from: e.EMAIL_FROM,
        reminders: false, batch: 10, maxBatches: 1,
      })
      if (s.claimed) console.info('activity email', s)
    } catch (err) {
      console.error('activity email failed', { step: err instanceof Error ? err.message : 'unknown' })
    }
  })
}
