// CM21 help guides, search shortcut and installable app, in a real browser. Run after reset.sh.
import { chromium } from 'playwright'
import fs from 'node:fs'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const B = 'http://localhost:3000'
const shots = '/mnt/project-files/coachmetric/redesign'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)

const browser = await chromium.launch()
const page = async (who, viewport, scale = 1) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); return p
}

// 1. A signed-out browser can fetch the manifest and icons; pages link to them.
const anon = await page(null, { width: 390, height: 844 })
const m = await anon.request.get(`${B}/manifest.webmanifest`)
const mj = m.ok() ? await m.json() : {}
ok('manifest served to signed-out browsers', m.status() === 200 && mj.name === 'CoachMetric' && mj.display === 'standalone' && mj.icons?.length === 3, `${m.status()}`)
const icon = await anon.request.get(`${B}/icons/icon-192.png`)
ok('app icon served', icon.status() === 200 && icon.headers()['content-type'] === 'image/png')
await anon.goto(`${B}/sign-in`, { waitUntil: 'networkidle' })
ok('pages link the manifest and home-screen icon', (await anon.locator('link[rel="manifest"]').count()) === 1 && (await anon.locator('link[rel="apple-touch-icon"]').count()) === 1)

// 2. Coach help: start, step through, finish, remembered, replay.
const q = await page('coach', { width: 1280, height: 900 }, 2)
await q.goto(`${B}/coach/${ws}/help`, { waitUntil: 'networkidle' })
ok('six guides: setup, search, review, forms, meals, install', (await q.locator('section.guide h2').allInnerTexts()).join('|') === 'Set up your workspace|Find anything fast|Review a check-in|Make and send your own form|Plan a client\'s meals|Install the app on your phone')
const setup = q.locator('section.guide', { has: q.getByRole('heading', { name: 'Set up your workspace' }) })
await setup.getByRole('button', { name: 'Start (5 steps)' }).click()
ok('step 1 of 5 with a link to the page', (await setup.innerText()).includes('Step 1 of 5') && (await setup.getByRole('link', { name: 'Open Invite clients' }).count()) === 1)
for (let i = 0; i < 4; i++) await setup.getByRole('button', { name: 'Next' }).click()
ok('last step plans the week', (await setup.innerText()).includes('Step 5 of 5') && (await setup.innerText()).includes('Add a Foundation habit'))
await setup.getByRole('button', { name: 'Back' }).click()
ok('back goes one step', (await setup.innerText()).includes('Weekly plan'))
await setup.getByRole('button', { name: 'Next' }).click()
await setup.getByRole('button', { name: 'Done' }).click()
await q.reload({ waitUntil: 'networkidle' })
ok('finished is remembered and can be replayed', (await setup.innerText()).includes('Finished') && (await setup.getByRole('button', { name: 'Replay (5 steps)' }).count()) === 1)
await setup.getByRole('button', { name: 'Replay (5 steps)' }).click()
ok('replay starts again at step 1', (await setup.innerText()).includes('Step 1 of 5'))
await q.screenshot({ path: `${shots}/33-coach-help.png` })
await setup.getByRole('link', { name: 'Open Invite clients' }).click()
await q.waitForURL(/\/invite$/)
ok('show me opens the page', q.url().endsWith('/invite'))

// 3. Ctrl+K opens search from any page; the last option lists every matching client.
await q.goto(`${B}/coach/${ws}/habits`, { waitUntil: 'networkidle' })
await q.keyboard.press('Control+k')
await q.locator('dialog[open] input[role=combobox]').waitFor()
ok('Ctrl+K opens search with the cursor in it', await q.evaluate(() => document.activeElement?.getAttribute('role') === 'combobox'))
await q.keyboard.type('Avery')
await q.getByRole('option', { name: 'Avery Example' }).waitFor()
await q.keyboard.press('End'); await q.keyboard.press('Enter')
await q.waitForURL(/clients\?q=Avery/); await q.locator('.filtersum').waitFor()
ok('search lands on matching clients', (await q.locator('main').innerText()).includes('Avery Example') && !(await q.locator('main').innerText()).includes('Blake Example'))

// 4. Phones: Help is in the menu; the client has install and weekly guides.
const ph = await page('coach', { width: 390, height: 844 })
await ph.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
await ph.locator('.topbar').getByRole('button', { name: /^Account menu/ }).click()
ok('phone menu lists Help', await ph.locator('#cm-account').getByRole('link', { name: 'Help' }).isVisible())
const c = await page('avery', { width: 390, height: 844 }, 2)
await c.goto(`${B}/c/${ws}/help`, { waitUntil: 'networkidle' })
const install = c.locator('section.guide', { has: c.getByRole('heading', { name: 'Install the app on your phone' }) })
await install.getByRole('button', { name: 'Start (4 steps)' }).click()
await install.getByRole('button', { name: 'Next' }).click()
ok('client install guide explains iPhone and Android', (await install.innerText()).includes('Add to Home Screen'))
ok('client help fits a phone', await c.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
await c.screenshot({ path: `${shots}/34-client-help-phone.png` })

await browser.close()
console.log(results.join('\n')); console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
process.exit(results.some((x) => x.startsWith('FAIL')) || errors.length ? 1 : 0)
