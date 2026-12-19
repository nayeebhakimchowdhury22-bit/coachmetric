import 'server-only'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { env } from '@/lib/env'

// A Supabase client acting as the signed-in user. Every query runs under that
// user's row-level security. There is no fallback identity.
export async function userClient() {
  const store = await cookies()
  const e = env()
  return createServerClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options)
        } catch {
          // Server components cannot set cookies; the proxy refreshes them instead.
        }
      },
    },
  })
}

// Verified user id, or null. Uses getClaims, which validates the token signature.
// Checked once per page render: the layout and the page share the answer.
export const currentUserId = cache(async (): Promise<string | null> => {
  const supabase = await userClient()
  const { data, error } = await supabase.auth.getClaims()
  if (error || !data?.claims?.sub) return null
  return data.claims.sub
})
