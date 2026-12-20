import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { env } from '@/lib/env'
import { keyring } from './crypto.ts'
import type { Deps } from './engine.ts'

// The server's handle for privileged wearable work: the job token (CRON_SECRET, checked by the database)
// and the token encryption key. Null when either is missing, so the feature stays off rather than half on.
export function wearableDeps(): Deps | null {
  const e = env()
  if (!e.CRON_SECRET || !e.WEARABLE_TOKEN_KEY) return null
  const ring = keyring(e.WEARABLE_TOKEN_KEY, e.WEARABLE_TOKEN_KEY_PREVIOUS)
  if (!ring) return null
  // Public key, no session: the job functions are the only thing this client can usefully call.
  const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  return {
    rpc: async (fn, args) => { const r = await db.rpc(fn, args); return { data: r.data, error: r.error ? { message: r.error.message } : null } },
    token: e.CRON_SECRET, ring, env: process.env as Record<string, string | undefined>, http: fetch,
  }
}

export const OAUTH_COOKIE = 'cm-wearable-oauth'
export type OAuthCookie = { s: string; v?: string; c: string; ws: string; p: string; u: string; exp: number }
