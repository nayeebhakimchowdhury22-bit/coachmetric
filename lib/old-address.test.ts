import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forwardOldAddress } from './old-address.ts'

const OLD = 'app.coachmetric.app', NEW = 'https://www.coachmetric.app'
const at = (path: string) => new URL(`https://${OLD}${path}`)

test('a page on the old address forwards to the same page on the new one', () => {
  assert.equal(forwardOldAddress('GET', OLD, at('/coach/abc/billing?tab=plan'), NEW), `${NEW}/coach/abc/billing?tab=plan`)
  assert.equal(forwardOldAddress('GET', OLD, at('/join'), NEW), `${NEW}/join`)
})

test('nothing forwards until APP_ORIGIN moves, so the old address never loops', () => {
  assert.equal(forwardOldAddress('GET', OLD, at('/sign-in'), `https://${OLD}`), null)
  assert.equal(forwardOldAddress('GET', OLD, at('/sign-in'), undefined), null)
})

test('webhooks, form posts and other hosts are served where they arrived', () => {
  assert.equal(forwardOldAddress('GET', OLD, at('/api/wearables/whoop/callback?code=x'), NEW), null)
  assert.equal(forwardOldAddress('POST', OLD, at('/sign-in'), NEW), null)
  assert.equal(forwardOldAddress('GET', 'www.coachmetric.app', at('/sign-in'), NEW), null)
  assert.equal(forwardOldAddress('GET', 'coachmetric-staging.vercel.app', at('/sign-in'), NEW), null)
})

test('a path that looks like another site stays on the new address', () => {
  assert.equal(new URL(forwardOldAddress('GET', OLD, at('//evil.example/x'), NEW)!).host, 'www.coachmetric.app')
})
