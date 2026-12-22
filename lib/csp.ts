// A per-request nonce lets Next.js's own scripts run while any injected script is refused.
// The browser only talks to this site and to Supabase (check-in videos upload there directly). Frames: this site's
// own sandboxed animation player and, once someone presses play, YouTube's privacy-enhanced player for demos.
export function contentSecurityPolicy(nonce: string, supabaseUrl: string, dev = false) {
  const supabase = new URL(supabaseUrl).origin
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    // Reply videos: the camera preview and a just-recorded take (blob:), and the private video files, which play
    // from Supabase Storage through two-minute links.
    `media-src 'self' blob: ${supabase}`,
    `font-src 'self'`,
    `frame-src 'self' https://www.youtube-nocookie.com`,
    `connect-src 'self' ${supabase}`,
    `frame-ancestors 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `object-src 'none'`,
    // Not when Supabase itself is plain http: only a local test stack can be (staging and production must use https,
    // see lib/env.ts), and upgrading would send its video links to an https address that isn't there.
    ...(dev || supabase.startsWith('http:') ? [] : ['upgrade-insecure-requests']),
  ].join('; ')
}
