// After a release, an open tab finds out: it reloads itself on the next page change when nothing was typed, and asks
// otherwise. The "release" is a changed answer from /api/version. Run after reset.sh. SHOTS=<dir> saves a screenshot.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'

const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000', SHOTS = process.env.SHOTS
const errors = [], results = []
const ok = (name, cond, extra = '') => { const r = `${cond ? 'PASS' : 'FAIL'} ${name}${!cond && extra ? ' — ' + extra : ''}`; results.push(r); console.log(r) }
const browser = await chromium.launch()
const open = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', bypassCSP: true })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.avery, domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.loads = 0; p.on('load', () => { p.loads++ })
  await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
  return p
}
const release = (p) => p.route('**/api/version', (r) => r.fulfill({ json: { build: 'newer' } }))
const back = (p) => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
const note = (p) => p.locator('.newver'), tab = (p, name) => p.locator('nav').getByRole('link', { name, exact: true }).last()

const v = await fetch(`${B}/api/version`)
ok('the live build is public and never cached', v.status === 200 && (await v.json()).build === 'local' && v.headers.get('cache-control') === 'no-store')

const a = await open()
await tab(a, 'Progress').tap(); await a.waitForURL(/progress/); await a.waitForLoadState('networkidle'); await a.waitForTimeout(500)
ok('with the same build nothing happens', a.loads === 1 && !(await note(a).count()))
await release(a)
await tab(a, 'Today').tap(); await a.waitForFunction(() => performance.getEntriesByType('navigation')[0].type === 'reload', null, { timeout: 8000 }).catch(() => {})
await a.waitForLoadState('networkidle')
ok('after a release, moving to another page loads the new version', a.loads === 2, `${a.loads} loads`)
await tab(a, 'Progress').tap(); await note(a).waitFor(); await a.waitForTimeout(500)
ok('if it still comes back old, it asks instead of looping', a.loads === 2, `${a.loads} loads`)

const b = await open()
await release(b); await back(b); await note(b).waitFor()
ok('coming back to the tab offers a refresh and does not force it', b.loads === 1 && /has been updated/.test(await note(b).innerText()))
ok('the note fits a phone', await b.evaluate(() => { const r = document.querySelector('.newver').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth + 1 }))
if (SHOTS) await b.screenshot({ path: `${SHOTS}/new-version.png` })
await b.getByRole('button', { name: 'Later' }).tap()
ok('it can wait', !(await note(b).count()))

// A save whose database function has changed since the page was opened says to refresh.
await db.query(`insert into public.meal_plans (workspace_id, client_id, day_type, meals, starts_on, set_by) select $1, c.id, 'training', '[{"foods":null,"protein_g":1,"carbs_g":1,"fat_g":1,"kcal":17}]', app.local_today($1), (select id from public.memberships where workspace_id = $1 and role = 'owner') from public.client_profiles c where c.workspace_id = $1 and c.display_name = 'Avery Example'`, [ws])
await db.query('alter function public.save_meal_adherence(uuid, date, text, boolean[], text) rename to save_meal_adherence_newer')
await db.query("notify pgrst, 'reload schema'"); await new Promise((r) => setTimeout(r, 1500))
const c = await open()
await c.goto(`${B}/c/${ws}/nutrition`, { waitUntil: 'networkidle' })
await c.locator('.nplan').getByRole('group', { name: 'Did you stick to Meal 1?' }).getByRole('radio', { name: 'Yes', exact: true }).check()
await c.getByRole('button', { name: 'Save answer' }).click()
ok('an out-of-date save says to refresh', await c.getByText('Refresh the page, then try again.').waitFor({ timeout: 8000 }).then(() => true, () => false), await c.locator('.nplan').innerText())
await db.query('alter function public.save_meal_adherence_newer(uuid, date, text, boolean[], text) rename to save_meal_adherence')
await db.query("notify pgrst, 'reload schema'")
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.some((x) => x.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end()
process.exit(results.some((x) => x.startsWith('FAIL')) ? 1 : 0)
