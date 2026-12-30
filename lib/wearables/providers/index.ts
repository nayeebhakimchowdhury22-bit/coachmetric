// Registry of web-connected providers and their configuration from the environment.
import type { ProviderKey } from '../catalogue.ts'
import { PROVIDER } from '../catalogue.ts'
import { whoop } from './whoop.ts'
import type { OAuthProvider, ProviderConfig } from './types.ts'

export const ADAPTERS: Partial<Record<ProviderKey, OAuthProvider>> = { whoop }

type EnvLike = Record<string, string | undefined>
const CREDS: Partial<Record<ProviderKey, [string, string]>> = {
  whoop: ['WHOOP_CLIENT_ID', 'WHOOP_CLIENT_SECRET'],
}

export const callbackPath = (p: ProviderKey) => `/api/wearables/${p}/callback`
export const webhookPath = (p: ProviderKey) => `/api/wearables/${p}/webhook`

export function providerConfig(p: ProviderKey, e: EnvLike): ProviderConfig | null {
  const names = CREDS[p]
  if (!names) return null
  // Trimmed: a space pasted into the hosting dashboard would otherwise make the provider reject the client.
  const [id, secret] = [e[names[0]]?.trim(), e[names[1]]?.trim()]
  if (!id || !secret || !e.APP_ORIGIN) return null
  // A local stand-in for provider servers, for automated tests only. The env check refuses it elsewhere.
  const base = e.APP_ENV === 'local' && e.WEARABLE_PROVIDER_BASE ? e.WEARABLE_PROVIDER_BASE : undefined
  return { clientId: id, clientSecret: secret, redirectUri: new URL(callbackPath(p), e.APP_ORIGIN).toString(), base }
}

// What a client sees on a provider card.
export type Availability = 'available' | 'not_configured' | 'native_app'
export function availability(p: ProviderKey, e: EnvLike): Availability {
  const info = PROVIDER[p]
  if (info.delivery !== 'web_oauth') return 'native_app'
  if (!e.WEARABLE_TOKEN_KEY || !providerConfig(p, e)) return 'not_configured'
  return 'available'
}
