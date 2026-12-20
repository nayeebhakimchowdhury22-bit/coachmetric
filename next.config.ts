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
  // Logo uploads (up to 2 MB) go through a server action.
  experimental: { serverActions: { bodySizeLimit: '3mb' } },
  async headers() {
    // The exercise animation frame may be framed by this site only; it sends its own frame headers.
    const framed = security.filter((h) => h.key !== 'X-Frame-Options')
    return [
      { source: '/:path((?!motion-frame/).*)', headers: security },
      { source: '/motion-frame/:path*', headers: framed },
    ]
  },
}

export default config
