// Progress photos in a real browser: a client adds front/side/back on Today from a big camera-sized JPEG with
// location data, the stored image is a small WebP with no metadata, nobody else can open it (another client,
// signed out), the coach sees and compares them on the client's Progress tab, and the client removes one.
// Run after reset.sh. Invented people and generated images only. SHOTS=<dir> saves screenshots there.
import { chromium } from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import pg from 'pg'
import sharp from 'sharp'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const page = async (who, vp = { width: 390, height: 844 }) => {
  const ctx = await browser.newContext({ viewport: vp, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: vp.width < 768 })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const shot = async (p, name, full = true) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }) }

// A 3000 x 4000 camera-style JPEG with a GPS position and a camera model in its EXIF data.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'))
const jpeg = async (name, r, g, b) => {
  const f = path.join(dir, name)
  await sharp({ create: { width: 3000, height: 4000, channels: 3, background: { r, g, b } } })
    .composite([{ input: Buffer.from(`<svg width="3000" height="4000"><circle cx="1500" cy="1600" r="700" fill="#fff"/></svg>`) }])
    .withExif({ IFD0: { Model: 'Test Camera 9' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '0/1 7/1 0/1' } })
    .jpeg({ quality: 92 }).toFile(f)
  return f
}
const front = await jpeg('front.jpg', 40, 90, 70), side = await jpeg('side.jpg', 60, 60, 110)
ok('the test photo carries location data', !!(await sharp(front).metadata()).exif)

const avery = (await db.query("select id from public.client_profiles where display_name = 'Avery Example'")).rows[0].id

// 1. Client adds photos on Today.
const p = await page('avery')
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
ok('Today offers front, side and back', (await p.locator('.dayphotos .padd').count()) === 3)
await p.locator('input[aria-label="Add front photo"]').setInputFiles(front)
await p.locator('.dayphotos .pslot.has').first().waitFor({ timeout: 20000 })
await p.locator('input[aria-label="Add side photo"]').setInputFiles(side)
await p.waitForFunction(() => document.querySelectorAll('.dayphotos .pslot.has').length === 2, null, { timeout: 20000 })
ok('two photos show as thumbnails', (await p.locator('.dayphotos .pslot.has img').count()) === 2)
await p.waitForFunction(() => [...document.querySelectorAll('.dayphotos img')].every((i) => i.complete && i.naturalWidth > 0))
ok('thumbnails load', true)
await shot(p, 'p1-today-photos')

const rows = (await db.query('select id, pose, octet_length(image) n, octet_length(thumb) t, width, height from public.progress_photos where client_id = $1 order by pose', [avery])).rows
ok('stored for today, one row per pose', rows.length === 2 && rows.map((r) => r.pose).join() === 'front,side')
const f = rows.find((r) => r.pose === 'front')
ok('stored small: full under 700 KB, thumb under 90 KB, at most 1200 px wide', f.n < 700000 && f.t < 90000 && f.width <= 1200 && f.height <= 1600, `${f.n} / ${f.t} bytes, ${f.width}x${f.height}`)

// 2. What the browser gets: a WebP with no metadata, never cached.
const res = await p.request.get(`${B}/progress-photo/${ws}/${f.id}`)
const body = await res.body()
const meta = await sharp(body).metadata()
ok('served as WebP', res.status() === 200 && res.headers()['content-type'] === 'image/webp' && meta.format === 'webp')
ok('no location or camera data survives', !meta.exif && !meta.xmp && !meta.iptc)
ok('never cached, never sniffed', /no-store/.test(res.headers()['cache-control'] ?? '') && res.headers()['x-content-type-options'] === 'nosniff')

// 3. Nobody else can open it.
const blake = await page('blake')
const r2 = await blake.request.get(`${B}/progress-photo/${ws}/${f.id}`)
ok('another client gets nothing', r2.status() === 404)
const anon = await page(null)
const r3 = await anon.request.get(`${B}/progress-photo/${ws}/${f.id}`, { maxRedirects: 0 })
ok('signed out gets nothing', r3.status() === 307 || r3.status() === 302 || r3.status() === 303)
const other = await page('other')
ok('a coach of another workspace gets nothing', (await other.request.get(`${B}/progress-photo/${ws}/${f.id}`)).status() === 404)

// An earlier day, so there is something to compare.
const old = await sharp(side).resize(600).webp().toBuffer(), oldThumb = await sharp(side).resize(240).webp().toBuffer()
await db.query(`insert into public.progress_photos (workspace_id, client_id, local_date, pose, image, thumb, width, height)
  values ($1, $2, current_date - 21, 'front', $3, $4, 600, 800)`, [ws, avery, old, oldThumb])

// 4. The client's Photos page: compare and all days.
await p.goto(`${B}/c/${ws}/photos`, { waitUntil: 'networkidle' })
ok('Photos page compares two days', (await p.locator('.cmpgrid img').count()) === 2)
ok('every day with photos is listed', (await p.locator('.photodays li').count()) === 2)
ok('Photos is in the More sheet', (await p.locator('#cm-more a', { hasText: 'Photos' }).count()) === 1)
ok('no sideways scroll on the Photos page', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
await p.getByRole('navigation', { name: 'Pose' }).getByRole('link', { name: 'Side' }).click(); await p.waitForURL(/pose=side/)
ok('pose switch', (await p.locator('.cmpgrid img').count()) === 2 && /Side photo/.test(await p.locator('.cmpgrid img').first().getAttribute('alt')))
await shot(p, 'p2-client-photos')

// 5. The coach sees them on the client's Progress tab.
const q = await page('coach', { width: 1280, height: 900 })
await q.goto(`${B}/coach/${ws}/clients/${avery}?tab=progress`, { waitUntil: 'networkidle' })
ok('coach sees the photos on the Progress tab', await q.getByRole('heading', { name: 'Progress photos' }).isVisible() && (await q.locator('.cmpgrid img').count()) === 2)
const cimg = await q.locator('.cmpgrid img').first().evaluate((i) => new Promise((r) => (i.complete ? r(i.naturalWidth) : (i.onload = () => r(i.naturalWidth)))))
ok('the coach can open the images', cimg > 0)
await q.locator('#compare').scrollIntoViewIfNeeded(); await shot(q, 'p3-coach-compare', false)

// 6. The client removes one (two taps).
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
await p.getByRole('button', { name: 'Remove side photo' }).click()
ok('first tap only asks', (await db.query("select count(*)::int n from public.progress_photos where client_id = $1 and pose = 'side'", [avery])).rows[0].n === 1)
await p.getByRole('button', { name: /Tap again to remove the side photo/ }).click()
await p.waitForFunction(() => document.querySelectorAll('.dayphotos .pslot.has').length === 1, null, { timeout: 10000 })
ok('second tap removes it', (await db.query("select count(*)::int n from public.progress_photos where client_id = $1 and pose = 'side'", [avery])).rows[0].n === 0)

// 7. A file that isn't an image is refused with a plain message.
const bad = path.join(dir, 'notes.jpg'); fs.writeFileSync(bad, 'just some text, not a photo')
await p.locator('input[aria-label="Add back photo"]').setInputFiles(bad)
await p.getByText(/Use a JPEG, PNG or WebP photo|could not be read/).waitFor({ timeout: 10000 })
ok('a non-image is refused', (await db.query("select count(*)::int n from public.progress_photos where client_id = $1 and pose = 'back'", [avery])).rows[0].n === 0)

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((r) => r.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close(); await db.end(); fs.rmSync(dir, { recursive: true, force: true })
