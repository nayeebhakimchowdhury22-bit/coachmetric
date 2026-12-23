import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { contentSecurityPolicy } from '@/lib/csp'
import { forwardOldAddress } from '@/lib/old-address'

// Refreshes the session cookie and keeps signed-out visitors away from private pages.
// Authorisation itself happens in the database; this is only the first gate.
const PUBLIC = ['/', '/sign-in', '/reset', '/join', '/start', '/privacy', '/terms', '/unsubscribe', '/demo', '/demo/diary', '/demo/diary.ics']
// Jobs authenticate with a bearer token; Stripe and wearable providers with a signature (see app/api).
// Unsubscribe links carry their own signature.
// The wearable connect and callback routes check the signed-in person themselves.
const MACHINE = ['/api/jobs/', '/api/email/', '/api/stripe/', '/api/wearables/']

export async function proxy(request: NextRequest) {
  // Temporary (307), so browsers don't remember it if the address ever has to move back.
  const moved = forwardOldAddress(request.method, request.headers.get('host'), request.nextUrl, process.env.APP_ORIGIN)
  if (moved) return NextResponse.redirect(moved, 307)

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return new NextResponse('Service not configured', { status: 503 })

  const nonce = btoa(crypto.randomUUID())
  const csp = contentSecurityPolicy(nonce, url, process.env.NODE_ENV === 'development')
  // Next.js reads the nonce from the request's CSP header and adds it to its own script tags.
  request.headers.set('x-nonce', nonce)
  request.headers.set('Content-Security-Policy', csp)
  let response = NextResponse.next({ request })

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        response = NextResponse.next({ request })
        for (const { name, value, options } of list) response.cookies.set(name, value, options)
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v)
      },
    },
  })
  const { data } = await supabase.auth.getClaims()
  const signedIn = !!data?.claims?.sub
  const path = request.nextUrl.pathname

  if (!signedIn && !PUBLIC.includes(path) && !MACHINE.some((p) => path.startsWith(p))) {
    const to = request.nextUrl.clone()
    to.pathname = '/sign-in'
    to.search = ''
    return NextResponse.redirect(to)
  }
  // Someone still signed in (the session lasts until they sign out, even after the browser is closed) goes straight
  // back into the app instead of the landing or sign-in page. The app's start page sends them to their workspace.
  // `/?home` is the logo on the sign-in and password pages: they asked for the homepage, so they get it.
  if (signedIn && ((path === '/' && !request.nextUrl.searchParams.has('home')) || path === '/sign-in')) {
    const to = request.nextUrl.clone()
    to.pathname = '/home'
    to.search = ''
    const r = NextResponse.redirect(to)
    // Keep any refreshed session cookies.
    for (const c of response.cookies.getAll()) r.cookies.set(c)
    return r
  }
  // The animation frame sends its own, stricter policy (see app/motion-frame).
  if (!path.startsWith('/motion-frame/')) response.headers.set('Content-Security-Policy', csp)
  // Personal pages are never cached.
  if (signedIn) response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = {
  // Static files a signed-out browser must be able to fetch: the icon, the app manifest and its icons,
  // coach logos and Home Screen icons under /brand (their route checks the fingerprint itself),
  // and the decorative photos under /photos. /api/version only says which build is live.
  matcher: ['/((?!api/version$|_next/static|_next/image|favicon.svg|robots.txt|manifest.webmanifest|icons/|brand/|photos/).*)'],
}
