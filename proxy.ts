import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'

// Refreshes the session cookie and keeps signed-out visitors away from private pages.
// Authorisation itself happens in the database; this is only the first gate.
const PUBLIC = ['/', '/sign-in', '/join']

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return new NextResponse('Service not configured', { status: 503 })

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

  if (!signedIn && !PUBLIC.includes(path)) {
    const to = request.nextUrl.clone()
    to.pathname = '/sign-in'
    to.search = ''
    return NextResponse.redirect(to)
  }
  // Personal pages are never cached.
  if (signedIn) response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.svg|robots.txt).*)'],
}
