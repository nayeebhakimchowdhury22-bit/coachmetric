// TEST ONLY. A stand-in for the Supabase gateway on a loopback port, so the real app can be
// driven in a browser against the local test database. /rest/v1 goes to a local PostgREST;
// /auth/v1/user answers from a locally signed test token. Never used outside local testing.
import http from 'node:http'
import crypto from 'node:crypto'
import pg from 'pg'
import fs from 'node:fs'
import path from 'node:path'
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
// ---------- Storage (TEST ONLY) ----------
// A small stand-in for Supabase Storage: file details go in the test database's storage.objects under the
// caller's row-level rules (as the real service does), the bytes in a temporary folder. Signed links are HMACs
// over the bucket, path, signer and expiry. Covers what the app uses: signed upload links, uploads to them,
// signed download links (with byte ranges) and removal.
const FILES = process.env.E2E_STORAGE_DIR || '/tmp/e2e-storage'
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const mac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url')
const linkToken = (o) => { const p = b64(o); return `${p}.${mac(p)}` }
function readToken(t) {
  const [p, m] = (t || '').split('.')
  if (!m || mac(p) !== m) return null
  const o = JSON.parse(Buffer.from(p, 'base64url').toString())
  return o.exp > Date.now() / 1000 ? o : null
}
async function asCaller(claims, fn) {
  const c = await db.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${claims ? 'authenticated' : 'anon'}`)
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims ?? {})])
    const r = await fn(c)
    await c.query('commit')
    return r
  } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
}
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS', 'access-control-expose-headers': '*' }
const sjson = (res, status, body) => { if (status >= 400 && process.env.E2E_STUB_DEBUG) console.error('storage', status, JSON.stringify(body)); res.writeHead(status, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)) }
const denied = (res, message = 'new row violates row-level security policy') => sjson(res, 400, { statusCode: '403', error: 'Unauthorized', message })
const fileOf = (bucket, name) => path.join(FILES, bucket, ...name.split('/').filter((x) => x && x !== '..'))

async function storage(req, res, url) {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end() }
  const bearer = (req.headers.authorization || '').replace(/^Bearer /, '')
  const claims = bearer && bearer !== req.headers.apikey ? verify(bearer) : null
  const parts = url.pathname.slice('/storage/v1/object/'.length).split('/').map(decodeURIComponent)
  const take = (n) => ({ bucket: parts[n], name: parts.slice(n + 1).join('/') })

  // Signed upload link: the caller must be allowed to insert at that address right now.
  if (req.method === 'POST' && parts[0] === 'upload' && parts[1] === 'sign') {
    const { bucket, name } = take(2)
    if (!claims) return denied(res)
    try {
      await asCaller(claims, async (c) => {
        await c.query('savepoint probe')
        await c.query('insert into storage.objects (bucket_id, name, owner, metadata) values ($1, $2, $3, $4)', [bucket, name, claims.sub, {}])
        await c.query('rollback to savepoint probe')
      })
    } catch { return denied(res) }
    const token = linkToken({ bucket, name, sub: claims.sub, up: true, exp: Math.floor(Date.now() / 1000) + 7200 })
    return sjson(res, 200, { url: `/object/upload/sign/${bucket}/${name}?token=${token}` })
  }
  // Upload to a signed link: checks the bucket's size and type limits, then stores the row as the signer.
  if (req.method === 'PUT' && parts[0] === 'upload' && parts[1] === 'sign') {
    const { bucket, name } = take(2)
    const t = readToken(url.searchParams.get('token'))
    if (!t || !t.up || t.bucket !== bucket || t.name !== name) return sjson(res, 400, { statusCode: '400', error: 'InvalidJWT', message: 'invalid signature' })
    const body = await readBody(req)
    const mimetype = String(req.headers['content-type'] || 'application/octet-stream')
    const b = (await db.query('select file_size_limit, allowed_mime_types from storage.buckets where id = $1', [bucket])).rows[0]
    if (!b) return sjson(res, 400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' })
    if (b.file_size_limit && body.length > Number(b.file_size_limit)) return sjson(res, 413, { statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' })
    if (b.allowed_mime_types?.length && !b.allowed_mime_types.includes(mimetype.split(';')[0])) return sjson(res, 400, { statusCode: '415', error: 'invalid_mime_type', message: `mime type ${mimetype} is not supported` })
    try {
      await asCaller({ sub: t.sub, role: 'authenticated', aal: 'aal2' }, (c) => c.query('insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values ($1, $2, $3::uuid, $3::text, $4)',
        [bucket, name, t.sub, { size: body.length, mimetype, contentLength: body.length }]))
    } catch (e) { if (process.env.E2E_STUB_DEBUG) console.error('upload insert', e.message); return /duplicate/.test(e.message) ? sjson(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }) : denied(res) }
    fs.mkdirSync(path.dirname(fileOf(bucket, name)), { recursive: true })
    fs.writeFileSync(fileOf(bucket, name), body)
    return sjson(res, 200, { Key: `${bucket}/${name}` })
  }
  // Signed download link: only for a file the caller can see.
  if (req.method === 'POST' && parts[0] === 'sign') {
    const { bucket, name } = take(1)
    const b = JSON.parse((await readBody(req)).toString() || '{}')
    const seen = claims ? await asCaller(claims, (c) => c.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).then((r) => r.rowCount).catch(() => 0) : 0
    if (!seen) return sjson(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
    const token = linkToken({ bucket, name, exp: Math.floor(Date.now() / 1000) + Math.min(+b.expiresIn || 60, 604800) })
    return sjson(res, 200, { signedURL: `/object/sign/${bucket}/${name}?token=${token}` })
  }
  if (req.method === 'GET' && parts[0] === 'sign') {
    const { bucket, name } = take(1)
    const t = readToken(url.searchParams.get('token'))
    if (!t || t.up || t.bucket !== bucket || t.name !== name) return sjson(res, 400, { statusCode: '400', error: 'InvalidJWT', message: 'jwt expired or invalid' })
    const row = (await db.query('select metadata from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).rows[0]
    const f = fileOf(bucket, name)
    if (!row || !fs.existsSync(f)) return sjson(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
    const all = fs.readFileSync(f)
    const type = (row.metadata?.mimetype || 'application/octet-stream').split(';')[0]
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
    if (m) {
      const start = m[1] ? +m[1] : Math.max(0, all.length - +m[2])
      const end = m[1] && m[2] ? Math.min(+m[2], all.length - 1) : all.length - 1
      if (start >= all.length) { res.writeHead(416, { 'content-range': `bytes */${all.length}`, ...cors }); return res.end() }
      res.writeHead(206, { 'content-type': type, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${all.length}`, 'accept-ranges': 'bytes', ...cors })
      return res.end(all.subarray(start, end + 1))
    }
    res.writeHead(200, { 'content-type': type, 'content-length': all.length, 'accept-ranges': 'bytes', ...cors })
    return res.end(all)
  }
  // Remove: whatever of the listed files the caller may delete.
  if (req.method === 'DELETE' && parts.length === 1) {
    const bucket = parts[0]
    const b = JSON.parse((await readBody(req)).toString() || '{}')
    const names = Array.isArray(b.prefixes) ? b.prefixes.map(String) : []
    if (!claims) return sjson(res, 200, [])
    const gone = await asCaller(claims, (c) => c.query('delete from storage.objects where bucket_id = $1 and name = any($2) returning name', [bucket, names])).then((r) => r.rows).catch(() => [])
    for (const g of gone) fs.rmSync(fileOf(bucket, g.name), { force: true })
    return sjson(res, 200, gone.map((g) => ({ name: g.name, bucket_id: bucket })))
  }
  return sjson(res, 404, { message: 'not in test stub' })
}

const readBody = (req) => new Promise((r) => { const b = []; req.on('data', (d) => b.push(d)); req.on('end', () => r(Buffer.concat(b))) })
// The real service names its API version, and the client reads `code` from an error only when it does.
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' }); res.end(JSON.stringify(body)) }
// Email codes: the stub accepts the fixed test code 123456 for any invented address and makes the user
// if needed, as Supabase does: with a random password, then confirmed. The real invite-or-approval rule lives in the database and is tested separately.
const TEST_CODE = '123456'
const TOTP_CODE = '654321'
// Passwords are kept as "e2e:<password>" in the disposable test database; nothing here is a real credential.
const userOf = async (id, email) => ({ id, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
  factors: (await db.query("select id, factor_type, status::text, now() created_at, now() updated_at from auth.mfa_factors where user_id = $1", [id])).rows })
async function session(id, email, aal = 'aal1') {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const access_token = sign({ sub: id, email, role: 'authenticated', aud: 'authenticated', aal, exp, iat: exp - 3600, session_id: crypto.randomUUID() })
  return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'e2e-not-used', user: await userOf(id, email) }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/auth/v1/otp' && req.method === 'POST') return json(res, 200, {})
  if (url.pathname === '/auth/v1/verify' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req)).toString() || '{}')
    if (b.token !== TEST_CODE || !/@example\.com$/.test(b.email || '')) return json(res, 403, { code: 'otp_expired', message: 'Token has expired or is invalid' })
    const email = b.email.toLowerCase()
    const found = await db.query('select id from auth.users where email = $1', [email])
    let id = found.rows[0]?.id
    if (!id) {
      id = (await db.query("insert into auth.users (id, email, encrypted_password) values (gen_random_uuid(), $1, 'e2e:' || gen_random_uuid()) returning id", [email])).rows[0].id
      await db.query('update auth.users set email_confirmed_at = now() where id = $1', [id])
    }
    return json(res, 200, await session(id, email))
  }
  if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
    const b = JSON.parse((await readBody(req)).toString() || '{}')
    const u = (await db.query('select id, email from auth.users where email = $1 and encrypted_password = $2 and email_confirmed_at is not null', [String(b.email).toLowerCase(), `e2e:${b.password}`])).rows[0]
    return u ? json(res, 200, await session(u.id, u.email)) : json(res, 400, { code: 'invalid_credentials', message: 'Invalid login credentials' })
  }
  const factor = /^\/auth\/v1\/factors\/([0-9a-f-]+)\/(challenge|verify)$/.exec(url.pathname)
  if (factor && req.method === 'POST') {
    const c = verify((req.headers.authorization || '').replace(/^Bearer /, ''))
    const b = JSON.parse((await readBody(req)).toString() || '{}')
    const own = c && (await db.query('select 1 from auth.mfa_factors where id = $1 and user_id = $2', [factor[1], c.sub])).rowCount
    if (!own) return json(res, 404, { code: 'mfa_factor_not_found', message: 'Factor not found' })
    if (factor[2] === 'challenge') return json(res, 200, { id: crypto.randomUUID(), type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 })
    if (b.code !== TOTP_CODE) return json(res, 422, { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' })
    await db.query("update auth.mfa_factors set status = 'verified' where id = $1", [factor[1]])
    return json(res, 200, await session(c.sub, c.email, 'aal2'))
  }
  if (url.pathname === '/auth/v1/user' && req.method === 'PUT') {
    const c = verify((req.headers.authorization || '').replace(/^Bearer /, ''))
    if (!c) return json(res, 401, { message: 'invalid' })
    const b = JSON.parse((await readBody(req)).toString() || '{}')
    const locked = c.aal !== 'aal2' && (await db.query("select 1 from auth.mfa_factors where user_id = $1 and status = 'verified'", [c.sub])).rowCount
    if (locked) return json(res, 401, { code: 'insufficient_aal', message: 'AAL2 session is required to update email or password when MFA is enabled.' })
    const same = (await db.query('select 1 from auth.users where id = $1 and encrypted_password = $2', [c.sub, `e2e:${b.password}`])).rowCount
    if (same) return json(res, 422, { code: 'same_password', message: 'New password should be different from the old password.' })
    await db.query('update auth.users set encrypted_password = $2 where id = $1', [c.sub, `e2e:${b.password}`])
    return json(res, 200, await userOf(c.sub, c.email))
  }
  if (url.pathname === '/auth/v1/user') {
    const c = verify((req.headers.authorization || '').replace(/^Bearer /, ''))
    return c ? json(res, 200, await userOf(c.sub, c.email)) : json(res, 401, { message: 'invalid' })
  }
  if (url.pathname.startsWith('/storage/v1/object/')) return storage(req, res, url).catch((e) => sjson(res, 500, { message: String(e.message) }))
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
