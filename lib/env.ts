import { z } from 'zod'

// Configuration is validated once at startup. A missing value, a value from the
// wrong environment, or a payment key that doesn't match STRIPE_MODE all stop the server from starting.

const appEnv = z.enum(['local', 'staging', 'production'])

const schema = z
  .object({
    APP_ENV: appEnv,
    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
    SUPABASE_SECRET_KEY: z.string().min(20).optional(),
    // Private Vercel Blob store for the nightly copy of coach video replies (lib/app/video-backup.ts).
    // Added by Vercel when the store is connected to the project.
    BLOB_READ_WRITE_TOKEN: z.string().min(20).optional(),
    STRIPE_SECRET_KEY: z.string().optional(),
    // 'live' takes real money: the founder's decision, set by hand next to a live key. Otherwise test mode.
    STRIPE_MODE: z.enum(['test', 'live']).default('test'),
    // The webhook secret and the monthly price for each paid plan. The two prices must
    // belong to two different Stripe products (the customer portal needs that to offer a switch).
    STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
    STRIPE_PRICE_PRO: z.string().regex(/^price_[A-Za-z0-9]{6,64}$/).optional(),
    STRIPE_PRICE_ELITE: z.string().regex(/^price_[A-Za-z0-9]{6,64}$/).optional(),
    // The first £39 price. No longer sold; kept so a subscription still on it is recognised as Pro.
    STRIPE_PRICE_PROFESSIONAL: z.string().regex(/^price_[A-Za-z0-9]{6,64}$/).optional(),
    // 'on' asks new subscribers where their business is and lets Stripe be the seller outside the UK, so Stripe
    // handles VAT and sales tax there. The founder's decision: see the runbook, section 6, before switching on.
    STRIPE_OVERSEAS: z.enum(['off', 'on']).default('off'),
    // Automated tests only: a loopback stand-in for Stripe's API.
    STRIPE_API_BASE: z.url().optional(),
    // Invitation email through Resend (P10). Both optional: without them the coach copies the link.
    RESEND_API_KEY: z.string().startsWith('re_').optional(),
    EMAIL_FROM: z.string().min(3).max(120).optional(),
    // Scheduled email job (P10). Vercel Cron sends it as a bearer token; the database holds its digest.
    CRON_SECRET: z.string().min(32).max(200).optional(),
    APP_ORIGIN: z.url(),
    // The founder's standing video call link for website demos. Without it the emails say a link will follow.
    DEMO_MEETING_URL: z.url().startsWith('https://').max(300).optional(),
    // Wearables. The token key encrypts provider tokens before they reach the database (32 bytes, base64);
    // the previous key is kept only while rotating. Provider credentials come from each developer portal.
    WEARABLE_TOKEN_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 random bytes, base64').optional(),
    WEARABLE_TOKEN_KEY_PREVIOUS: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 random bytes, base64').optional(),
    WHOOP_CLIENT_ID: z.string().min(8).max(200).optional(),
    WHOOP_CLIENT_SECRET: z.string().min(8).max(400).optional(),
    OURA_CLIENT_ID: z.string().min(8).max(200).optional(),
    OURA_CLIENT_SECRET: z.string().min(8).max(400).optional(),
    GARMIN_CLIENT_ID: z.string().min(8).max(200).optional(),
    GARMIN_CLIENT_SECRET: z.string().min(8).max(400).optional(),
    GOOGLE_HEALTH_CLIENT_ID: z.string().min(8).max(200).optional(),
    GOOGLE_HEALTH_CLIENT_SECRET: z.string().min(8).max(400).optional(),
    // Automated tests only: a local stand-in for provider servers.
    WEARABLE_PROVIDER_BASE: z.url().optional(),
    // AI-assisted coaching (docs/ai-assist.md). Without a provider every feature still works from the
    // deterministic rules; nothing is sent anywhere. The key stays on the server.
    AI_PROVIDER: z.enum(['none', 'anthropic']).optional(),
    ANTHROPIC_API_KEY: z.string().min(20).max(400).optional(),
    AI_MODEL: z.string().regex(/^[a-z0-9][a-z0-9.\-]{2,80}$/).optional(),
    AI_TIMEOUT_MS: z.coerce.number().int().min(2000).max(60000).optional(),
    AI_DAILY_CALL_CAP: z.coerce.number().int().min(1).max(2000).optional(),
    // Automated tests only: a loopback stand-in for the provider's API.
    AI_PROVIDER_BASE: z.url().optional(),
  })
  .superRefine((v, ctx) => {
    const isLoopback = (u: string) => /^(https?:\/\/)(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(u)
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })

    if (v.APP_ENV === 'local') {
      if (!isLoopback(v.NEXT_PUBLIC_SUPABASE_URL)) fail('NEXT_PUBLIC_SUPABASE_URL', 'local must use a loopback Supabase')
      if (!isLoopback(v.APP_ORIGIN)) fail('APP_ORIGIN', 'local must use a loopback origin')
    } else {
      for (const k of ['NEXT_PUBLIC_SUPABASE_URL', 'APP_ORIGIN'] as const) {
        if (isLoopback(v[k])) fail(k, `${v.APP_ENV} must not point at a loopback address`)
        if (!v[k].startsWith('https://')) fail(k, `${v.APP_ENV} must use https`)
      }
    }
    // The Supabase URL is the bare project address. A path such as /rest/v1 (the Data API URL
    // Supabase also shows) makes every auth call go to the wrong place and fail with 404.
    try {
      const u = new URL(v.NEXT_PUBLIC_SUPABASE_URL)
      if (u.pathname !== '/' || u.search || u.hash)
        fail('NEXT_PUBLIC_SUPABASE_URL', 'must be the project URL only, with nothing after the host (no /rest/v1)')
    } catch {
      /* z.url() already reported it */
    }
    if (v.WEARABLE_PROVIDER_BASE && (v.APP_ENV !== 'local' || !isLoopback(v.WEARABLE_PROVIDER_BASE)))
      fail('WEARABLE_PROVIDER_BASE', 'only for local tests, on a loopback address')
    if (v.AI_PROVIDER_BASE && (v.APP_ENV !== 'local' || !isLoopback(v.AI_PROVIDER_BASE)))
      fail('AI_PROVIDER_BASE', 'only for local tests, on a loopback address')
    if (v.STRIPE_API_BASE && (v.APP_ENV !== 'local' || !isLoopback(v.STRIPE_API_BASE)))
      fail('STRIPE_API_BASE', 'only for local tests, on a loopback address')
    if (v.AI_PROVIDER === 'anthropic' && !v.ANTHROPIC_API_KEY) fail('ANTHROPIC_API_KEY', 'needed when AI_PROVIDER is anthropic')
    // Secret or restricted keys. The mode and the key must agree, so a live key pasted in by mistake
    // stops the server instead of charging someone, and live mode can't quietly run on a test key.
    if (v.STRIPE_MODE === 'live') {
      if (v.APP_ENV === 'local') fail('STRIPE_MODE', 'live is never on a local machine')
      if (!/^(sk|rk)_live_/.test(v.STRIPE_SECRET_KEY ?? '')) fail('STRIPE_SECRET_KEY', 'STRIPE_MODE=live needs a live key')
    } else if (v.STRIPE_SECRET_KEY && !/^(sk|rk)_test_/.test(v.STRIPE_SECRET_KEY))
      fail('STRIPE_SECRET_KEY', 'only Stripe test keys are allowed unless STRIPE_MODE=live')
  })

export type Env = z.infer<typeof schema>

export function parseEnv(source: Record<string, string | undefined>): Env {
  const r = schema.safeParse(source)
  if (!r.success) {
    // Name the settings, never print their values.
    const names = [...new Set(r.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`))]
    throw new Error('Invalid configuration\n- ' + names.join('\n- '))
  }
  return r.data
}

let cached: Env | undefined
export function env(): Env {
  cached ??= parseEnv(process.env)
  return cached
}
