// Joining in a real browser: landing and pricing buttons lead to /start, a new coach gives a business name and
// email, enters the emailed code, chooses a password, creates the workspace on the free Starter plan and lands in it.
// Run after reset.sh. Invented addresses only (the local auth stub accepts code 123456 for @example.com).
import { chromium } from 'playwright'
import pg from 'pg'
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const email = `joiner-${Date.now()}@example.com`

for (const [vp, tag] of [[{ width: 1440, height: 900 }, 'desktop'], [{ width: 390, height: 844 }, 'phone']]) {
  const ctx = await browser.newContext({ viewport: vp, reducedMotion: 'reduce' })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(B + '/', { waitUntil: 'networkidle' })
  ok(`${tag}: top bar has Get started`, (await p.locator('.mk-nav > .mk-btn').innerText()).trim() === 'Get started' && (await p.locator('.mk-nav > .mk-btn').getAttribute('href')) === '/start')
  ok(`${tag}: no "invitation only" on the landing page`, !/invitation only/i.test(await p.locator('main').innerText()))
  await p.locator('.plan2 a.btn', { hasText: 'Grow your business' }).click(); await p.waitForURL('**/start?plan=pro')
  ok(`${tag}: Pro button opens the join page with a Starter note`, /start free on Starter/i.test(await p.locator('main').innerText()))
  ok(`${tag}: start page fits the screen`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await ctx.close()
}

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/New_York' })
const p = await ctx.newPage()
p.on('pageerror', (e) => errors.push(e.message))
await p.goto(B + '/start', { waitUntil: 'networkidle' })
await p.locator('button[type=submit]').click()
await p.locator('#start-msg').filter({ hasText: /\w/ }).waitFor({ timeout: 10000 }).catch(() => {})
ok('empty form explains what is missing', /valid email|business name/i.test(await p.locator('#start-msg').innerText()))
await p.fill('#business', 'Joiner Strength Co')
await p.fill('#email', email)
await p.locator('button[type=submit]').click()
await p.locator('#code').waitFor()
const a = (await db.query('select source, business_name from public.coach_approvals where email = $1', [email])).rows[0]
ok('sign-up recorded as a self approval', a?.source === 'self' && a?.business_name === 'Joiner Strength Co')
await p.fill('#code', '123456'); await p.locator('button[type=submit]').click()
await p.fill('#new-password', 'kettle river lamp'); await p.locator('button[type=submit]').click()
await p.waitForURL('**/welcome')
ok('code and password lead to workspace set-up', p.url().endsWith('/welcome'))
// Filled in once the page is running, so give it a moment.
ok('the time zone of the device is chosen', await p.waitForFunction(() => document.querySelector('#tz')?.value === 'America/New_York', null, { timeout: 5000 }).then(() => true, () => false))
ok('any time zone can be picked', (await p.locator('#tz option').count()) > 300)
const signedIn = await ctx.storageState()
for (const [zone, want] of [['Europe/London', 'Europe/London'], ['Asia/Calcutta', /^Asia\/(Calcutta|Kolkata)$/], ['UTC', 'Europe/London']]) {
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: zone, storageState: signedIn })
  const q = await c2.newPage(); q.on('pageerror', (e) => errors.push(e.message))
  await q.goto(B + '/welcome', { waitUntil: 'networkidle' })
  const v = await q.locator('#tz').inputValue()
  ok(`a device in ${zone} starts on a sensible zone and fits a phone`, (typeof want === 'string' ? v === want : want.test(v))
    && await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v)
  await c2.close()
}
await p.getByLabel('Time zone').selectOption('America/Los_Angeles')
await p.getByRole('button', { name: /create workspace/i }).click()
await p.waitForURL(/\/coach\/[0-9a-f-]{36}$/)
ok('workspace created and opened, with no authenticator step', true)
const s = (await db.query(`select w.name, w.time_zone, s.plan, s.status from public.coach_approvals a join public.workspaces w on w.id = a.workspace_id
  join public.workspace_subscriptions s on s.workspace_id = w.id where a.email = $1`, [email])).rows[0]
ok('new workspace is on the free Starter plan', s?.name === 'Joiner Strength Co' && s?.plan === 'starter' && s?.status === 'active', JSON.stringify(s))
ok('the chosen time zone is saved', s?.time_zone === 'America/Los_Angeles', s?.time_zone)
await ctx.close()

await browser.close(); await db.end()
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
const failed = results.filter((r) => r.startsWith('FAIL')).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
