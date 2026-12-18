import { z } from 'zod'

// Configuration is validated once at startup. A missing value, a value from the
// wrong environment, or a live payment key all stop the server from starting.

const appEnv = z.enum(['local', 'staging', 'production'])

const schema = z
  .object({
    APP_ENV: appEnv,
    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
    SUPABASE_SECRET_KEY: z.string().min(20).optional(),
    STRIPE_SECRET_KEY: z.string().optional(),
    // P09: Stripe test mode. The webhook secret and the one allowed price for Professional (£39/month).
    STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
    STRIPE_PRICE_PROFESSIONAL: z.string().regex(/^price_[A-Za-z0-9]{6,64}$/).optional(),
    // Invitation email through Resend (P10). Both optional: without them the coach copies the link.
    RESEND_API_KEY: z.string().startsWith('re_').optional(),
    EMAIL_FROM: z.string().min(3).max(120).optional(),
    // Scheduled email job (P10). Vercel Cron sends it as a bearer token; the database holds its digest.
    CRON_SECRET: z.string().min(32).max(200).optional(),
    APP_ORIGIN: z.url(),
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
    // P09: live payment keys are refused everywhere until a separate human approval.
    // Secret or restricted keys, test mode only.
    if (v.STRIPE_SECRET_KEY && !/^(sk|rk)_test_/.test(v.STRIPE_SECRET_KEY))
      fail('STRIPE_SECRET_KEY', 'only Stripe test keys are allowed')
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
