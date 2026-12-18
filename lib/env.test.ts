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
  assert.throws(() => parseEnv({ ...staging, STRIPE_PRICE_PROFESSIONAL: 'prod_123456' }))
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
