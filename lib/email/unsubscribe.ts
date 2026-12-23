// Unsubscribe links for the optional emails. The link works without signing in, so it is signed: nobody can switch off
// someone else's emails, and a link can do nothing but switch one kind of email off. It holds an account id, no address.
import { createHmac, timingSafeEqual } from 'node:crypto'

export type StopKind = 'updates' | 'reminders'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const sign = (body: string, secret: string) => createHmac('sha256', secret).update(`unsubscribe:v1:${body}`).digest('base64url')

export const stopToken = (person: string, kind: StopKind, secret: string) => `${person}.${kind}.${sign(`${person}.${kind}`, secret)}`

export function readStopToken(token: string | null | undefined, secret: string | undefined): { person: string; kind: StopKind } | null {
  if (!token || token.length > 200 || !secret || secret.length < 32) return null
  const [person, kind, mac, ...rest] = token.split('.')
  if (rest.length || !mac || !UUID.test(person) || (kind !== 'updates' && kind !== 'reminders')) return null
  const want = Buffer.from(sign(`${person}.${kind}`, secret)), got = Buffer.from(mac)
  return want.length === got.length && timingSafeEqual(want, got) ? { person, kind } : null
}

// page: for people, asks before switching off. oneClick: for the mail app's own button, which posts to it.
export function stopLinks(origin: string, person: string, kind: StopKind, secret: string) {
  const site = origin.replace(/\/+$/, ''), t = stopToken(person, kind, secret)
  return { page: `${site}/unsubscribe?t=${t}`, oneClick: `${site}/api/email/unsubscribe?t=${t}` }
}
