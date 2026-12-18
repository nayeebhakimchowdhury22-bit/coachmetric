// TEST ONLY. Signs short-lived local test tokens with the throwaway E2E secret.
import crypto from 'node:crypto'
const b64u = (b) => Buffer.from(b).toString('base64url')
export function sign(payload) {
  const secret = process.env.E2E_JWT_SECRET
  if (!secret || secret.length < 32) throw new Error('E2E_JWT_SECRET missing')
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const p = b64u(JSON.stringify(payload))
  return `${h}.${p}.${crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`
}
