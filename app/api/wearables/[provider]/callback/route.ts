import { NextResponse, type NextRequest } from 'next/server'
import { cookies } from 'next/headers'
import { userClient, currentUserId } from '@/lib/supabase/server'
import { env } from '@/lib/env'
import { isProvider } from '@/lib/wearables/catalogue'
import { open, safeEqual, sha256 } from '@/lib/wearables/crypto'
import { saveTokens } from '@/lib/wearables/engine'
import { ADAPTERS, providerConfig } from '@/lib/wearables/providers'
import { OAUTH_COOKIE, wearableDeps, type OAuthCookie } from '@/lib/wearables/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// The provider sends the client back here after they sign in and approve access.
// Checks, in order: the sealed cookie this browser got when it started (same person, same provider,
// under 10 minutes old), the state in the URL equals the one in the cookie, and the database agrees it is
// the state attached to this client's connection (used once). Only then is the code exchanged, server-side.
// The client then chooses what to import (step 4) and share (step 5); the first import runs at step 6.
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  const e = env()
  const url = request.nextUrl
  const jar = await cookies()
  const raw = jar.get(OAUTH_COOKIE)?.value
  jar.delete({ name: OAUTH_COOKIE, path: '/api/wearables' })
  const deps = wearableDeps()
  const back = (ws: string | null, q: string) => NextResponse.redirect(new URL(ws ? `/c/${ws}/devices/connect?provider=${provider}&${q}` : '/home', e.APP_ORIGIN), 303)
  if (!deps || !isProvider(provider) || !raw) return back(null, '')
  const c = JSON.parse(open(deps.ring, raw, 'oauth') ?? 'null') as OAuthCookie | null
  const uid = await currentUserId()
  if (!c || c.exp < Date.now() || c.p !== provider || !uid || c.u !== uid) return back(c?.ws ?? null, 'step=3&error=expired')
  const state = url.searchParams.get('state') ?? ''
  if (!safeEqual(state, c.s)) return back(c.ws, 'step=3&error=expired')
  const supabase = await userClient()
  const { data: ok } = await supabase.rpc('wearable_consume_state', { ws: c.ws, connection: c.c, state_digest: `\\x${sha256(state).toString('hex')}` })
  if (ok !== provider) return back(c.ws, 'step=3&error=expired')
  // The client said no at the provider, or the provider refused.
  if (url.searchParams.get('error')) return back(c.ws, 'step=3&error=denied')
  const code = url.searchParams.get('code')
  const a = ADAPTERS[provider], cfg = providerConfig(provider, process.env)
  if (!code || code.length > 2000 || !a || !cfg) return back(c.ws, 'step=3&error=failed')
  try {
    const t = await a.exchange(cfg, deps.http, { code, verifier: c.v })
    const who = await a.identity(cfg, deps.http, t.access)
    await saveTokens(deps, c.c, t, { userId: who.userId, device: who.device })
  } catch (err) {
    // A code only, never the provider's response.
    console.error('wearable connect failed', { provider, step: err instanceof Error ? err.message.slice(0, 40) : 'unknown' })
    return back(c.ws, 'step=3&error=failed')
  }
  return back(c.ws, `step=4&connection=${c.c}`)
}
