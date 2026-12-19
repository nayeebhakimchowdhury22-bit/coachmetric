// TEST ONLY. A stand-in for the Supabase gateway on a loopback port, so the real app can be
// driven in a browser against the local test database. /rest/v1 goes to a local PostgREST;
// /auth/v1/user answers from a locally signed test token. Never used outside local testing.
import http from 'node:http'
import crypto from 'node:crypto'
import pg from 'pg'
import { sign } from './sign.mjs'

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

const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: process.env.E2E_DB || 'cm_e2e', max: 2 })
// reset.sh ends every connection to the test database; drop the idle one quietly and reconnect next time.
db.on('error', () => {})
const readBody = (req) => new Promise((r) => { const b = []; req.on('data', (d) => b.push(d)); req.on('end', () => r(Buffer.concat(b))) })
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
// Email codes: the stub accepts the fixed test code 123456 for any invented address and makes the user
// if needed. The real invite-or-approval rule lives in the database and is tested separately.
const TEST_CODE = '123456'

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/auth/v1/otp' && req.method === 'POST') return json(res, 200, {})
  if (url.pathname === '/auth/v1/verify' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}')
    if (b.token !== TEST_CODE || !/@example\.com$/.test(b.email || '')) return json(res, 403, { code: 'otp_expired', message: 'Token has expired or is invalid' })
    const email = b.email.toLowerCase()
    const found = await db.query('select id from auth.users where email = $1', [email])
    const id = found.rows[0]?.id ?? (await db.query('insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), $1, now()) returning id', [email])).rows[0].id
    const exp = Math.floor(Date.now() / 1000) + 3600
    const user = { id, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
    const access_token = sign({ sub: id, email, role: 'authenticated', aud: 'authenticated', aal: 'aal1', exp, iat: exp - 3600, session_id: crypto.randomUUID() })
    return json(res, 200, { access_token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'e2e-not-used', user })
  }
  if (url.pathname === '/auth/v1/user') {
    const c = verify((req.headers.authorization || '').replace(/^Bearer /, ''))
    res.writeHead(c ? 200 : 401, { 'content-type': 'application/json' })
    return res.end(JSON.stringify(c ? { id: c.sub, aud: 'authenticated', role: 'authenticated', email: c.email, email_confirmed_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } : { message: 'invalid' }))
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
