// Calls to provider APIs: a timeout on every request, retries with exponential backoff for 429 and 5xx
// (honouring Retry-After, capped so a serverless function never waits long), and errors mapped to codes.
import { ProviderError, type Http } from './providers/types.ts'

export type CallOpts = { retries?: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void>; maxWaitMs?: number }
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function backoffMs(attempt: number, retryAfterSeconds: number | null, cap = 8000): number {
  if (retryAfterSeconds !== null && Number.isFinite(retryAfterSeconds)) return Math.min(cap, Math.max(0, retryAfterSeconds * 1000))
  return Math.min(cap, 500 * 2 ** attempt)
}

export async function callJson<T>(http: Http, url: string, init: RequestInit, o: CallOpts = {}): Promise<T> {
  const retries = o.retries ?? 2
  const sleep = o.sleep ?? pause
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await http(url, { ...init, signal: AbortSignal.timeout(o.timeoutMs ?? 15000) })
    } catch {
      if (attempt < retries) { await sleep(backoffMs(attempt, null, o.maxWaitMs)); continue }
      throw new ProviderError('network')
    }
    if (res.ok) {
      if (res.status === 204) return undefined as T
      try { return (await res.json()) as T } catch { throw new ProviderError('bad_response', res.status) }
    }
    const ra = res.headers.get('retry-after')
    const retryAfter = ra !== null && /^\d+$/.test(ra) ? Number(ra) : null
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      await sleep(backoffMs(attempt, retryAfter, o.maxWaitMs)); continue
    }
    await res.body?.cancel().catch(() => {})
    if (res.status === 401) throw new ProviderError('unauthorised', 401)
    if (res.status === 403) throw new ProviderError('forbidden', 403)
    if (res.status === 404) throw new ProviderError('not_found', 404)
    if (res.status === 429) throw new ProviderError('rate_limited', 429, retryAfter)
    if (res.status === 400) throw new ProviderError('invalid_grant', 400)
    throw new ProviderError(res.status >= 500 ? 'server' : 'bad_response', res.status)
  }
}

export const form = (o: Record<string, string>) => new URLSearchParams(o).toString()
