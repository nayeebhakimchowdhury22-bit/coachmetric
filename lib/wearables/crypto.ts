// Encryption for provider tokens and the short-lived OAuth cookie: AES-256-GCM with a random 96-bit IV.
// The key lives only in the server's environment (WEARABLE_TOKEN_KEY, 32 bytes, base64), never in the
// database, so a copy of the database alone cannot be used to call a provider.
//
// Format: "<keyId>.<iv>.<tag>.<ciphertext>" (base64url parts). The key id allows a later key rotation:
// add the new key, re-encrypt on the next token refresh, then remove the old one.
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export type Keyring = { current: string; keys: Record<string, Buffer> }

const b64u = (b: Buffer) => b.toString('base64url')

export function keyring(raw: string | undefined, previous?: string): Keyring | null {
  if (!raw) return null
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new Error('WEARABLE_TOKEN_KEY must be 32 bytes, base64')
  const keys: Record<string, Buffer> = { [keyId(key)]: key }
  if (previous) {
    const old = Buffer.from(previous, 'base64')
    if (old.length === 32) keys[keyId(old)] = old
  }
  return { current: keyId(key), keys }
}

// A short, stable, non-secret name for a key.
function keyId(key: Buffer) {
  return 'k' + createHash('sha256').update(key).digest('hex').slice(0, 8)
}

export function seal(ring: Keyring, plain: string, aad = ''): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', ring.keys[ring.current]!, iv)
  if (aad) c.setAAD(Buffer.from(aad))
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return [ring.current, b64u(iv), b64u(c.getAuthTag()), b64u(body)].join('.')
}

// Returns null for anything tampered with, truncated, or sealed with an unknown key.
export function open(ring: Keyring, sealed: string, aad = ''): string | null {
  const parts = sealed.split('.')
  if (parts.length !== 4) return null
  const [kid, iv, tag, body] = parts as [string, string, string, string]
  const key = ring.keys[kid]
  if (!key) return null
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
    if (aad) d.setAAD(Buffer.from(aad))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

export const keyIdOf = (sealed: string) => sealed.split('.')[0] ?? ''

// Random values for OAuth: state and the PKCE verifier (RFC 7636: 43-128 unreserved characters).
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
export function randomToken(length: number): string {
  const out: string[] = []
  while (out.length < length) {
    for (const b of randomBytes(length * 2)) {
      if (b < 248 && out.length < length) out.push(ALNUM[b % 62]!) // 248 = 4 * 62: no modulo bias
    }
  }
  return out.join('')
}
export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')
export const sha256 = (s: string) => createHash('sha256').update(s).digest()

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
