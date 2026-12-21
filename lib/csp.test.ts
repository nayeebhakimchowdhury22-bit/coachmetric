import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contentSecurityPolicy } from './csp.ts'

const csp = contentSecurityPolicy('abc123', 'https://ref.supabase.example.com')
const rule = (name: string) => csp.split('; ').find((d) => d.startsWith(name + ' ')) ?? ''

test('scripts need the nonce; no inline or eval in production', () => {
  assert.match(rule('script-src'), /'nonce-abc123'/)
  assert.doesNotMatch(rule('script-src'), /unsafe-inline|unsafe-eval/)
})

test('the browser may only connect to this site and the Supabase origin', () => {
  assert.equal(rule('connect-src'), "connect-src 'self' https://ref.supabase.example.com")
})

test('framing, plugins and foreign form posts are refused', () => {
  assert.equal(rule('frame-ancestors'), "frame-ancestors 'none'")
  assert.equal(rule('object-src'), "object-src 'none'")
  assert.equal(rule('form-action'), "form-action 'self'")
})

test('development adds eval for hot reload only', () => {
  assert.match(contentSecurityPolicy('n', 'http://127.0.0.1:54321', true), /unsafe-eval/)
})

test('frames only from this site and YouTube\'s privacy-enhanced player', () => {
  assert.equal(rule('frame-src'), "frame-src 'self' https://www.youtube-nocookie.com")
})

test('media plays from this site, recordings in progress and the Supabase origin only', () => {
  assert.equal(rule('media-src'), "media-src 'self' blob: https://ref.supabase.example.com")
})

test('https everywhere in production; a local http Supabase is left as it is', () => {
  assert.match(csp, /upgrade-insecure-requests/)
  assert.doesNotMatch(contentSecurityPolicy('n', 'http://127.0.0.1:54321'), /upgrade-insecure-requests/)
})
