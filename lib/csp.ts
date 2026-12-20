// A per-request nonce lets Next.js's own scripts run while any injected script is refused.
// The browser only talks to this site and to Supabase (the MFA page enrols a factor directly). Frames: this site's
// own sandboxed animation player and, once someone presses play, YouTube's privacy-enhanced player for demos.
export function contentSecurityPolicy(nonce: string, supabaseUrl: string, dev = false) {
  const supabase = new URL(supabaseUrl).origin
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `font-src 'self'`,
    `frame-src 'self' https://www.youtube-nocookie.com`,
    `connect-src 'self' ${supabase}`,
    `frame-ancestors 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `object-src 'none'`,
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ')
}
