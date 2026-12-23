// The pilot address. Links to it are in emails already sent, so it keeps working and forwards to APP_ORIGIN.
const OLD_HOSTS = ['app.coachmetric.app']

// Where to send a page request that arrived on an old address, or null to serve it as usual.
// Until APP_ORIGIN names a different host nothing is forwarded, so there is never a loop.
// /api/ is always served where it was called: webhook senders don't follow redirects.
export function forwardOldAddress(method: string, host: string | null, url: URL, appOrigin: string | undefined): string | null {
  if ((method !== 'GET' && method !== 'HEAD') || !host || !appOrigin || !OLD_HOSTS.includes(host.toLowerCase())) return null
  if (url.pathname.startsWith('/api/')) return null
  const to = new URL(appOrigin)
  if (to.host === host.toLowerCase()) return null
  to.pathname = url.pathname
  to.search = url.search
  return to.toString()
}
