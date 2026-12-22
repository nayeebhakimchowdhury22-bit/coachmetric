// Logo upload and app icons (CM19) in a real browser. Run after reset.sh. Invented names and images only.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
import sharp from 'sharp'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const B = 'http://localhost:3000'
const shots = process.env.SHOTS || '/mnt/project-files/coachmetric/redesign'
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e', max: 2 })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const row = async () => (await db.query('select logo_version, logo_ratio from public.workspaces where id = $1', [ws])).rows[0]

// An invented logo: a dark rounded mark and a wordmark-like bar on transparency.
fs.mkdirSync('/tmp/e2e-logo', { recursive: true })
const svgArt = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300"><rect x="10" y="30" width="240" height="240" rx="48" fill="#1e3a8a"/><path d="M70 200 L130 90 L190 200 Z" fill="#fff"/><rect x="300" y="110" width="560" height="80" rx="14" fill="#0f172a"/></svg>`
await sharp(Buffer.from(svgArt)).png().toFile('/tmp/e2e-logo/logo.png')
await sharp(Buffer.from(svgArt)).flatten({ background: '#ffffff' }).jpeg().withExif({ IFD0: { Artist: 'SECRET-MARKER' } }).toFile('/tmp/e2e-logo/logo.jpg')
fs.writeFileSync('/tmp/e2e-logo/evil.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
fs.writeFileSync('/tmp/e2e-logo/fake.png', Buffer.concat([Buffer.from('<html><script>alert(1)</script></html>')]))

const browser = await chromium.launch()
const open = async (who, viewport, opts = {}) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: opts.scale ?? 1, colorScheme: opts.scheme ?? 'light' })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${who} console: ${m.text()}`) })
  return p
}
const status = (p) => p.locator('.logoform [role=status]')
const loaded = (loc) => loc.evaluate((img) => img.decode().then(() => img.naturalWidth > 0, () => false))

// 1. The coach finds the section, and bad files are refused with a reason.
const q = await open('coach', { width: 1280, height: 900 }, { scale: 2 })
await q.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
ok('Settings has a Logo and app icon section', await q.getByRole('heading', { name: 'Logo and app icon' }).isVisible())
ok('before upload the app icon is CoachMetric’s own', await q.getByAltText(/CoachMetric Home Screen icon/).isVisible())
const file = q.locator('.logoform input[type=file]')
await file.setInputFiles('/tmp/e2e-logo/evil.svg')
await q.waitForTimeout(300)
ok('an SVG is refused in the browser with a reason', /SVG logos are not accepted/.test(await status(q).innerText()), await status(q).innerText())
await file.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: fs.readFileSync('/tmp/e2e-logo/fake.png') })
await q.waitForTimeout(300)
ok('a file named .png that is really HTML is refused', /PNG, JPEG or WebP/.test(await status(q).innerText()), await status(q).innerText())
ok('nothing stored after refusals', (await row()).logo_version === null)

// 2. A JPEG with metadata uploads; the server redraws it.
await file.setInputFiles('/tmp/e2e-logo/logo.jpg')
await q.getByText('Logo saved.').waitFor({ timeout: 15000 })
const r1 = await row()
ok('upload stores a fingerprint and the logo shape', /^[0-9a-f]{16}$/.test(r1.logo_version ?? '') && Math.abs(Number(r1.logo_ratio) - 3) < 0.01, JSON.stringify(r1))
await q.waitForLoadState('networkidle')
ok('settings shows the uploaded logo', await loaded(q.getByAltText('Your current logo')))
ok('settings shows the new Home Screen icon', await loaded(q.getByAltText('Your Home Screen icon')))
ok('the client app preview uses the logo', (await q.locator('.bpv-logo').count()) === 2)
ok('the invitation email preview uses the logo', /<img src="[^"]+" alt="/.test(await q.locator('iframe.mailframe').getAttribute('srcdoc')))
await q.locator('#s-logo').scrollIntoViewIfNeeded()
await q.screenshot({ path: `${shots}/87-settings-logo.png`, clip: await q.locator('section[aria-labelledby=s-logo]').boundingBox() })

// 3. The image addresses: public, immutable, PNG only, and only for the live fingerprint.
const v1 = r1.logo_version
const anon = await (await browser.newContext()).request
const img = await anon.get(`${B}/brand/${ws}/${v1}-logo.png`)
const body = await img.body()
ok('logo loads without signing in', img.status() === 200 && img.headers()['content-type'] === 'image/png')
ok('logo is cached for good and locked down', /immutable/.test(img.headers()['cache-control']) && /sandbox/.test(img.headers()['content-security-policy']) && img.headers()['x-content-type-options'] === 'nosniff')
ok('stored logo is a fresh PNG without the original metadata', body.subarray(0, 4).toString('hex') === '89504e47' && !body.includes('SECRET-MARKER'))
const m1 = await sharp(body).metadata()
ok('stored logo is at most 512 pixels', m1.width === 512 && m1.height === 171, `${m1.width}x${m1.height}`)
for (const [k, s] of [['192', 192], ['512', 512], ['180', 180]]) {
  const res = await anon.get(`${B}/brand/${ws}/${v1}-${k}.png`)
  const meta = await sharp(await res.body()).metadata()
  ok(`${k} icon is ${s} square and opaque`, res.status() === 200 && meta.width === s && meta.height === s && !meta.hasAlpha)
}
ok('a made-up fingerprint is not found', (await anon.get(`${B}/brand/${ws}/0123456789abcdef-logo.png`)).status() === 404)
ok('a bad file name is not found', (await anon.get(`${B}/brand/${ws}/${v1}-logo.svg`)).status() === 404)
ok('a bad workspace id is not found', (await anon.get(`${B}/brand/not-a-uuid/${v1}-logo.png`)).status() === 404)
const man = await anon.get(`${B}/brand/${ws}/manifest.webmanifest`)
const mj = await man.json()
ok('the Home Screen manifest names the business and opens this workspace', man.status() === 200 && mj.start_url === `/c/${ws}` && mj.scope === `/c/${ws}` && typeof mj.name === 'string' && mj.name.length > 0, JSON.stringify({ name: mj.name, start: mj.start_url }))
ok('the manifest lists the coach icons', mj.icons?.length === 2 && mj.icons.every((i) => i.src.includes(v1)))
ok('the manifest says nothing about clients', !JSON.stringify(mj).match(/Avery|Blake|example\.com/))

// 4. Clients see the logo on phone and desktop; the page links the workspace's manifest and icon.
const c = await open('avery', { width: 390, height: 844 }, { scale: 3 })
await c.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
await c.locator('.tb-phone[popovertarget=cm-account]').click()
const phoneLogo = c.locator('#cm-account .acctlogo')
ok('phone: the client sees the coach logo in the account menu', await phoneLogo.isVisible() && await loaded(phoneLogo))
ok('phone: the account menu names the business', (await c.locator('#cm-account .accthead small').innerText()).length > ' · Client'.length)
ok('the page links this workspace’s manifest', (await c.locator('link[rel=manifest]').getAttribute('href')) === `/brand/${ws}/manifest.webmanifest`)
ok('the page links the coach’s Home Screen icon', (await c.locator('link[rel=apple-touch-icon]').getAttribute('href'))?.endsWith(`${v1}-180.png`))
await c.screenshot({ path: `${shots}/88-client-logo-phone.png` })
const cd = await open('avery', { width: 1280, height: 860 }, { scale: 2 })
await cd.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('desktop: the client sees the coach logo in the sidebar', await cd.locator('.sidehead .cobrand img').isVisible())
await cd.screenshot({ path: `${shots}/89-client-logo-desktop.png` })

// 5. The coach's own screens show it only when they opt in.
await q.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
ok('coach dashboard keeps the CoachMetric look by default', (await q.locator('.cobrand, .tb-logo').count()) === 0)

// 6. A PNG replaces it; the old address stops working. Then removing it restores the default.
await q.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
await q.locator('.logoform input[type=file]').setInputFiles('/tmp/e2e-logo/logo.png')
await q.getByText('Logo saved.').waitFor({ timeout: 15000 })
const v2 = (await row()).logo_version
ok('replacing gives a new fingerprint', v2 && v2 !== v1)
ok('the old address stops working', (await anon.get(`${B}/brand/${ws}/${v1}-logo.png`)).status() === 404)
await q.getByRole('button', { name: 'Remove logo' }).click()
await q.getByText('Logo removed.').waitFor({ timeout: 10000 })
ok('removing clears it', (await row()).logo_version === null)
ok('removed logo no longer loads', (await anon.get(`${B}/brand/${ws}/${v2}-logo.png`)).status() === 404)
await c.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('the client sees CoachMetric again', (await c.locator('.cobrand, .acctlogo').count()) === 0)
const mj2 = await (await anon.get(`${B}/brand/${ws}/manifest.webmanifest`)).json()
ok('the manifest falls back to the CoachMetric icons', mj2.icons?.[0]?.src === '/icons/icon-192.png')

// 7. Keyboard: the upload control is reachable and announced.
await q.goto(`${B}/coach/${ws}/settings`, { waitUntil: 'networkidle' })
await q.locator('.logoform input[type=file]').focus()
ok('the file picker takes keyboard focus with a visible ring', await q.locator('.filebtn').evaluate((l) => getComputedStyle(l).outlineStyle !== 'none'))

await browser.close(); await db.end()
console.log(results.join('\n'))
console.log(`${results.filter((r) => r.startsWith('PASS')).length} passed, ${results.filter((r) => r.startsWith('FAIL')).length} failed`)
console.log('ERRORS:', errors.length ? errors.join('\n') : 'none')
