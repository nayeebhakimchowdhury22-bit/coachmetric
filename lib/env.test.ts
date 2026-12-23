import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEnv } from './env.ts'

const local = {
  APP_ENV: 'local',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_placeholder_0000',
  APP_ORIGIN: 'http://localhost:3000',
}
const staging = {
  APP_ENV: 'staging',
  NEXT_PUBLIC_SUPABASE_URL: 'https://staging-ref.supabase.example.com',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_placeholder_0000',
  APP_ORIGIN: 'https://staging.example.com',
}

test('a complete local configuration is accepted', () => {
  assert.equal(parseEnv(local).APP_ENV, 'local')
})

test('missing settings stop startup and name the setting', () => {
  assert.throws(() => parseEnv({ ...local, NEXT_PUBLIC_SUPABASE_URL: undefined }), /NEXT_PUBLIC_SUPABASE_URL/)
  assert.throws(() => parseEnv({ ...local, APP_ENV: undefined }), /APP_ENV/)
})

test('mixed settings are refused: staging pointing at a local database', () => {
  assert.throws(() => parseEnv({ ...staging, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' }), /loopback/)
})

test('local pointing at a hosted database is refused', () => {
  assert.throws(() => parseEnv({ ...local, NEXT_PUBLIC_SUPABASE_URL: 'https://prod-ref.supabase.example.com' }), /loopback/)
})

test('non-local environments must use https', () => {
  assert.throws(() => parseEnv({ ...staging, APP_ORIGIN: 'http://staging.example.com' }), /https/)
})

test('live Stripe keys are refused', () => {
  assert.throws(() => parseEnv({ ...staging, STRIPE_SECRET_KEY: 'sk_live_x' }), /test keys/)
  assert.equal(parseEnv({ ...staging, STRIPE_SECRET_KEY: 'sk_test_x' }).STRIPE_SECRET_KEY, 'sk_test_x')
  assert.throws(() => parseEnv({ ...staging, STRIPE_SECRET_KEY: 'rk_live_x' }), /test keys/)
  assert.equal(parseEnv({ ...staging, STRIPE_SECRET_KEY: 'rk_test_x' }).STRIPE_SECRET_KEY, 'rk_test_x')
  assert.throws(() => parseEnv({ ...staging, STRIPE_WEBHOOK_SECRET: 'not-a-secret' }))
  for (const k of ['STRIPE_PRICE_PRO', 'STRIPE_PRICE_ELITE', 'STRIPE_PRICE_PROFESSIONAL'])
    assert.throws(() => parseEnv({ ...staging, [k]: 'prod_123456' }), new RegExp(k))
  assert.equal(parseEnv(staging).STRIPE_OVERSEAS, 'off', 'overseas sales stay off unless someone switches them on')
  assert.throws(() => parseEnv({ ...staging, STRIPE_OVERSEAS: 'yes' }), /STRIPE_OVERSEAS/)
  assert.throws(() => parseEnv({ ...staging, STRIPE_API_BASE: 'http://127.0.0.1:54350' }), /local tests/)
  assert.equal(parseEnv({ ...local, STRIPE_API_BASE: 'http://127.0.0.1:54350' }).STRIPE_API_BASE, 'http://127.0.0.1:54350')
})

test('a live Stripe key needs STRIPE_MODE=live, and the two must agree', () => {
  assert.equal(parseEnv(staging).STRIPE_MODE, 'test')
  const live = { ...staging, STRIPE_MODE: 'live' }
  for (const k of ['sk_live_x', 'rk_live_x']) assert.equal(parseEnv({ ...live, STRIPE_SECRET_KEY: k }).STRIPE_MODE, 'live')
  assert.throws(() => parseEnv({ ...live, STRIPE_SECRET_KEY: 'sk_test_x' }), /live key/)
  assert.throws(() => parseEnv(live), /live key/)
  assert.throws(() => parseEnv({ ...staging, STRIPE_MODE: 'yes' }), /STRIPE_MODE/)
  assert.throws(() => parseEnv({ ...local, STRIPE_MODE: 'live', STRIPE_SECRET_KEY: 'sk_live_x' }), /never on a local/)
})

test('error messages never contain the secret values', () => {
  try {
    parseEnv({ ...staging, STRIPE_SECRET_KEY: 'sk_live_SECRET123' })
  } catch (e) {
    assert.doesNotMatch(String(e), /SECRET123/)
  }
})

test('the Supabase URL must not carry a path such as /rest/v1', () => {
  assert.throws(() => parseEnv({ ...staging, NEXT_PUBLIC_SUPABASE_URL: 'https://staging-ref.supabase.example.com/rest/v1' }), /rest\/v1/)
  assert.throws(() => parseEnv({ ...staging, NEXT_PUBLIC_SUPABASE_URL: 'https://staging-ref.supabase.example.com/rest/v1/' }), /nothing after the host/)
  assert.equal(parseEnv({ ...staging, NEXT_PUBLIC_SUPABASE_URL: 'https://staging-ref.supabase.example.com/' }).APP_ENV, 'staging')
})

test('wearable settings: a 32-byte token key, and the provider stand-in only for local tests', () => {
  const key = Buffer.alloc(32, 1).toString('base64')
  assert.equal(parseEnv({ ...staging, WEARABLE_TOKEN_KEY: key }).WEARABLE_TOKEN_KEY, key)
  assert.throws(() => parseEnv({ ...staging, WEARABLE_TOKEN_KEY: Buffer.alloc(16).toString('base64') }), /WEARABLE_TOKEN_KEY/)
  assert.throws(() => parseEnv({ ...staging, WEARABLE_PROVIDER_BASE: 'http://127.0.0.1:4010' }), /WEARABLE_PROVIDER_BASE/)
  assert.equal(parseEnv({ ...local, WEARABLE_PROVIDER_BASE: 'http://127.0.0.1:4010' }).WEARABLE_PROVIDER_BASE, 'http://127.0.0.1:4010')
})
