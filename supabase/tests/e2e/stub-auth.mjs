// TEST ONLY. A stand-in for the Supabase gateway on a loopback port, so the real app can be
// driven in a browser against the local test database. /rest/v1 goes to a local PostgREST;
// /auth/v1/user answers from a locally signed test token. Never used outside local testing.
import http from 'node:http'
import crypto from 'node:crypto'

const SECRET = process.env.E2E_JWT_SECRET
const REST = process.env.E2E_REST || 'http://127.0.0.1:54330'
const PORT = +(process.env.E2E_PORT || 54321)
if (!SECRET || SECRET.length < 32) throw new Error('E2E_JWT_SECRET missing')

function verify(token) {
  const [h, p, s] = (token || '').split('.')
  if (!s) return null
  const good = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')
  if (good.length !== s.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(s))) return null
  const c = JSON.parse(Buffer.from(p, 'base64url').toString())
  return c.exp > Date.now() / 1000 ? c : null
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/auth/v1/user') {
    const c = verify((req.headers.authorization || '').replace(/^Bearer /, ''))
    res.writeHead(c ? 200 : 401, { 'content-type': 'application/json' })
    return res.end(JSON.stringify(c ? { id: c.sub, aud: 'authenticated', role: 'authenticated', email: c.email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } : { message: 'invalid' }))
  }
  if (url.pathname.startsWith('/rest/v1/')) {
    const body = await new Promise((r) => { const b = []; req.on('data', (d) => b.push(d)); req.on('end', () => r(Buffer.concat(b))) })
    const headers = { ...req.headers }
    delete headers.host; delete headers['content-length']
    // Like the real gateway: a bearer that is the publishable key itself (not a user JWT) means anon.
    if (headers.authorization && headers.authorization === `Bearer ${headers.apikey}`) delete headers.authorization
    const target = REST + url.pathname.slice('/rest/v1'.length) + url.search
    const r = await fetch(target, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body })
    const out = Buffer.from(await r.arrayBuffer())
    const h = {}
    r.headers.forEach((v, k) => { if (!['content-encoding', 'transfer-encoding', 'content-length'].includes(k)) h[k] = v })
    res.writeHead(r.status, h)
    return res.end(out)
  }
  res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"message":"not in test stub"}')
}).listen(PORT, '127.0.0.1', () => console.log('stub on', PORT))
