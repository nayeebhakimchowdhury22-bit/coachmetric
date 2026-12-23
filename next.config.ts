import type { NextConfig } from 'next'

const security = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  // Private app: never indexed. The public brochure site is a separate project (P13).
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
]

const config: NextConfig = {
  poweredByHeader: false,
  // Baked into pages and into /api/version alike, so an open page can tell when a newer build is live.
  env: { APP_BUILD: process.env.VERCEL_GIT_COMMIT_SHA ?? 'local' },
  // Logo uploads (up to 2 MB) go through a server action.
  experimental: { serverActions: { bodySizeLimit: '3mb' } },
  async headers() {
    // The exercise animation frame may be framed by this site only; it sends its own frame headers.
    const framed = security.filter((h) => h.key !== 'X-Frame-Options')
    // Coaches record reply videos with their camera, microphone or screen, wherever they reply to a check-in
    // (the review page and the quick-reply panels on Today, Clients and Check-ins). Clients' pages stay locked.
    const recording = { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=()' }
    return [
      { source: '/:path((?!motion-frame/).*)', headers: security },
      { source: '/coach/:path*', headers: [recording] },
      { source: '/motion-frame/:path*', headers: framed },
    ]
  },
}

export default config
