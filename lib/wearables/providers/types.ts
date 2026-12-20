// The contract every web-connected provider implements. Adding a provider means one new file that
// fulfils this interface and one entry in the registry; the sync engine, storage, permissions and UI
// stay as they are. Phone-only stores (Apple Health, Health Connect) send readings from the phone app
// instead and do not implement the OAuth half.
import type { MetricKey, ProviderKey } from '../catalogue.ts'

export type Tokens = { access: string; refresh: string | null; expiresAt: string | null; scopes: string[] | null }

// One reading, as the database's wearable upsert expects it.
export type ObsRow = {
  metric: MetricKey
  value: number | null
  original_value: number | null
  original_unit: string | null
  at: string // ISO instant (start of a session, or the moment of a daily reading)
  end?: string | null
  offset: number | null // minutes east of UTC recorded with the reading, if the provider gave one
  tz: string // the client's IANA time zone used when no offset was given
  date: string // local date it belongs to
  record: string // provider record id, stable across re-sends
  updated: string | null // the provider's own last-modified time, so an older copy never wins
  quality: 'valid' | 'pending' | 'unscorable' | 'calibrating'
  details?: Record<string, unknown> | null
  device?: string | null
}

export type ProviderConfig = { clientId: string; clientSecret: string; redirectUri: string; base?: string }
export type Http = typeof fetch
export type Window = { from: Date; to: Date; timeZone: string }
export type WebhookEvent = { type: string; objectId: string | null; providerUserId: string | null }
export type EventResult = { rows: ObsRow[]; deleted: string[] }

export interface OAuthProvider {
  key: ProviderKey
  // false until the provider's own approval and an end-to-end test with a real account.
  implemented: boolean
  stateLength: number
  pkce: boolean
  authorizeUrl(cfg: ProviderConfig, o: { state: string; scopes: string[]; challenge?: string }): string
  exchange(cfg: ProviderConfig, http: Http, o: { code: string; verifier?: string }): Promise<Tokens>
  refresh(cfg: ProviderConfig, http: Http, refreshToken: string): Promise<Tokens>
  revoke(cfg: ProviderConfig, http: Http, access: string): Promise<void>
  identity(cfg: ProviderConfig, http: Http, access: string): Promise<{ userId: string; device: string | null }>
  fetchWindow(cfg: ProviderConfig, http: Http, access: string, w: Window, metrics: Set<MetricKey>): Promise<{ rows: ObsRow[]; fetched: number }>
  handleEvent?(cfg: ProviderConfig, http: Http, access: string, e: WebhookEvent, timeZone: string, metrics: Set<MetricKey>): Promise<EventResult>
  scopesFor(metrics: MetricKey[]): string[]
}

// Errors carry a short code that is safe to log and store (never a token, body or health value).
export type ProviderErrorCode = 'unauthorised' | 'forbidden' | 'rate_limited' | 'server' | 'bad_response' | 'network' | 'invalid_grant' | 'not_found'
export class ProviderError extends Error {
  code: ProviderErrorCode
  status: number | null
  retryAfter: number | null
  constructor(code: ProviderErrorCode, status: number | null = null, retryAfter: number | null = null) {
    super(code)
    this.code = code; this.status = status; this.retryAfter = retryAfter
  }
}
