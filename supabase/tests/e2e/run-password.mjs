// Email and password sign-in, for coaches and clients. Run after reset.sh, with E2E_JWT_SECRET set as for seed.mjs.
// Invented people only. The stub accepts emailed code 123456 and authenticator code 654321. SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', PW = 'kettle river lamp', PW2 = 'orchid tram window'
const browser = await chromium.launch()
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const path = (p) => new URL(p.url()).pathname
const shot = async (p, n) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true })
async function page(cookie, width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })
  if (cookie) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookie, domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); return p
}
const submit = (p) => p.locator('main button[type=submit]').click()
const alert = async (p, id) => { await p.locator(id).filter({ hasText: /\w/ }).waitFor(); return p.locator(id).innerText() }
async function login(p, email, password) { await p.goto(`${B}/sign-in`, { waitUntil: 'networkidle' }); await p.fill('#email', email); await p.fill('#password', password); await submit(p) }
async function code(p, email) { await p.goto(`${B}/reset`, { waitUntil: 'networkidle' }); await p.fill('#email', email); await submit(p); await p.fill('#code', '123456'); await submit(p); await p.locator('#new-password').waitFor() }
const avery = (await db.query("select email from auth.users where email like '%avery%'")).rows[0].email
const coach = 'e2e-coach@example.com'
const coachId = (await db.query('select id from auth.users where email = $1', [coach])).rows[0].id
await db.query('update auth.users set encrypted_password = null where email = any($1)', [[avery, coach]])

try {
  // A client who joined before passwords.
  let p = await page(null)
  await login(p, avery, PW)
  const refused = await alert(p, '#signin-msg')
  await shot(p, 'sign-in-refused')
  await login(p, 'nobody@example.com', PW)
  ok('no password yet and no such account get the same answer', refused === (await alert(p, '#signin-msg')) && /don’t match/.test(refused))
  await p.getByRole('link', { name: /Forgotten your password/ }).click(); await p.waitForURL('**/reset')
  await code(p, avery)
  await shot(p, 'choose-password')
  await p.fill('#new-password', 'short'); await submit(p)
  ok('a short password is refused', /at least 10/i.test(await alert(p, '#pw-msg')))
  await p.fill('#new-password', 'Password123!'); await submit(p)
  await p.locator('#pw-msg').filter({ hasText: 'easy to guess' }).waitFor()
  await p.getByRole('button', { name: 'Show password' }).click()
  ok('Show reveals what was typed', (await p.locator('#new-password').getAttribute('type')) === 'text')
  await p.fill('#new-password', PW); await submit(p); await p.waitForURL(`**/c/${ws}`)
  ok('client creates a password and lands in the app', true)

  // Signs in with it, and stays signed in after the browser closes.
  p = await page(null)
  await login(p, avery, 'wrong password here')
  ok('a wrong password is refused', /don’t match/.test(await alert(p, '#signin-msg')))
  await login(p, `  ${avery.toUpperCase()} `, PW); await p.waitForURL(`**/c/${ws}`)
  ok('client signs in with email and password', true)
  const state = await p.context().storageState()
  const kept = state.cookies.filter((c) => c.name.startsWith('sb-'))
  const days = Math.min(...kept.map((c) => (c.expires - Date.now() / 1000) / 86400))
  ok('the session cookie outlives the browser by a year or more', kept.length > 0 && days > 365, `${Math.round(days)} days`)
  const again = await (await browser.newContext({ storageState: state })).newPage()
  await again.goto(B, { waitUntil: 'networkidle' })
  ok('reopening the browser goes straight into the app', path(again) === `/c/${ws}`, path(again))

  // Someone still signed in from before passwords.
  await db.query('update auth.users set encrypted_password = null where email = $1', [avery])
  p = await page(cookies.avery)
  await p.goto(`${B}/home`, { waitUntil: 'networkidle' })
  ok('a signed-in client without a password is asked to create one', path(p) === '/password', path(p))
  ok('and is not asked for an authenticator', !(await p.locator('#pw-totp').count()))
  await p.fill('#new-password', PW2); await submit(p); await p.waitForURL(`**/c/${ws}`)
  await p.goto(`${B}/password`, { waitUntil: 'networkidle' })
  ok('once only', path(p) === `/c/${ws}`, path(p))

  // A coach whose authenticator is set up.
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [coachId])
  p = await page(null, 1280)
  await code(p, coach)
  await p.fill('#new-password', PW); await submit(p)
  ok('a coach needs their authenticator code to set a password', /6-digit code/.test(await alert(p, '#pw-msg')))
  await p.fill('#pw-totp', '111111'); await submit(p)
  await p.locator('#pw-msg').filter({ hasText: 'did not work' }).waitFor()
  ok('a wrong authenticator code changes nothing', (await db.query('select encrypted_password p from auth.users where id = $1', [coachId])).rows[0].p === null)
  await shot(p, 'coach-choose-password')
  await p.goto(`${B}/home`, { waitUntil: 'networkidle' })
  ok('a coach who leaves half way is asked again', path(p) === '/password', path(p))
  await p.getByRole('link', { name: 'Do this later' }).click(); await p.waitForURL(`**/coach/${ws}`)
  ok('a coach without their phone can carry on', true)
  await p.goto(`${B}/password`, { waitUntil: 'networkidle' })
  await p.fill('#new-password', PW); await p.fill('#pw-totp', '654321'); await submit(p); await p.waitForURL(`**/coach/${ws}`)
  p = await page(null, 1280)
  await login(p, coach, PW); await p.waitForURL(`**/coach/${ws}`)
  ok('coach signs in with a password alone', true)
  await p.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
  await p.getByRole('link', { name: 'Change password' }).click(); await p.waitForURL('**/reset')
  ok('settings leads to changing it', true)
  await code(p, coach)
  await p.fill('#new-password', PW); await p.fill('#pw-totp', '654321'); await submit(p); await p.waitForURL(`**/coach/${ws}`)
  ok('typing the same password again is fine', true)

  p = await page(null); await p.goto(`${B}/password`)
  ok('a signed-out visitor cannot open the create page', path(p) === '/sign-in', path(p))
  await shot(p, 'sign-in')
} catch (e) { results.push(`FAIL stopped: ${e.message.split('\n')[0]}`) } finally {
  await db.query('delete from auth.mfa_factors where user_id = $1', [coachId])
  await db.query("update auth.users set encrypted_password = 'e2e-placeholder' where email = any($1)", [[avery, coach]])
  await browser.close(); await db.end()
}
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
if (results.some((r) => r.startsWith('FAIL'))) process.exit(1)
