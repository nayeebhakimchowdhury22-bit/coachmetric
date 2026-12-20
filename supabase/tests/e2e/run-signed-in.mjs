// Staying signed in, and two-step set up once. Run after reset.sh, with E2E_JWT_SECRET set as for seed.mjs. Invented people only.
// A coach whose authenticator is set up reaches their workspace from an email-code session (aal1) without
// being asked for a code; one who never set it up is sent to set-up; anyone still signed in who opens the
// landing or sign-in page goes straight back into the app; a signed-out visitor still sees both pages.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import { sign } from './sign.mjs'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const browser = await chromium.launch()
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)

// The coach's session as it is after signing in with the emailed code only (no authenticator code this time).
const coachId = (await db.query("select id from auth.users where email = 'e2e-coach@example.com'")).rows[0].id
const exp = Math.floor(Date.now() / 1000) + 3600
const token = sign({ sub: coachId, email: 'e2e-coach@example.com', role: 'authenticated', aud: 'authenticated', aal: 'aal1', exp, iat: exp - 3600, session_id: crypto.randomUUID() })
const aal1 = 'base64-' + Buffer.from(JSON.stringify({ access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'e2e-not-used',
  user: { id: coachId, email: 'e2e-coach@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } })).toString('base64url')

async function page(cookie) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  if (cookie) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookie, domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); return p
}
const path = (p) => new URL(p.url()).pathname

try {
  await db.query('delete from auth.mfa_factors where user_id = $1', [coachId])
  let p = await page(aal1)
  await p.goto(`${B}/home`)
  ok('coach without a set-up authenticator is sent to set it up', path(p) === '/mfa', path(p))
  await p.goto(`${B}/coach/${ws}`)
  ok('and cannot open the workspace', path(p) === '/mfa', path(p))

  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [coachId])
  p = await page(aal1)
  await p.goto(`${B}/home`, { waitUntil: 'networkidle' })
  ok('coach with an authenticator set up once goes straight to the workspace, no code asked', path(p) === `/coach/${ws}`, path(p))
  ok('the workspace shows client records', (await p.locator('main').textContent()).includes('Avery'))

  for (const start of ['/', '/sign-in']) {
    await p.goto(`${B}${start}`, { waitUntil: 'networkidle' })
    ok(`signed-in coach opening ${start} lands back in the app`, path(p) === `/coach/${ws}`, path(p))
  }
  const c = await page(cookies.avery)
  await c.goto(`${B}/sign-in`, { waitUntil: 'networkidle' })
  ok('signed-in client opening /sign-in lands on their app', path(c) === `/c/${ws}`, path(c))

  const anon = await page(null)
  await anon.goto(`${B}/`); ok('signed-out visitor still sees the landing page', path(anon) === '/', path(anon))
  await anon.goto(`${B}/sign-in`); ok('signed-out visitor still sees sign-in', path(anon) === '/sign-in', path(anon))
} finally {
  await db.query('delete from auth.mfa_factors where user_id = $1', [coachId])
  await browser.close(); await db.end()
}
console.log(results.join('\n'))
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
if (results.some((r) => r.startsWith('FAIL'))) process.exit(1)
