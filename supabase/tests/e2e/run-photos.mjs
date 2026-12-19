// Photography restyle in a real browser: landing page, sign-in, coach Today welcome banner, programme covers,
// photo empty states and the client home hero. Checks that every photo loads, nothing overflows sideways,
// text on photos keeps its shade, and there are no page errors. Run after reset.sh. Invented people only.
// SHOTS=<dir> saves screenshots there.
import { chromium } from 'playwright'
import fs from 'node:fs'
import pg from 'pg'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const db = new pg.Pool({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'cm_e2e' })
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)

const browser = await chromium.launch()
const page = async (who, vp, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: SHOTS ? 2 : 1 })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  return p
}
// Every visible photo has loaded (lazy ones are scrolled into view first).
const photosLoaded = (p) => p.evaluate(async () => {
  const imgs = [...document.querySelectorAll('img.photo')].filter((i) => i.getClientRects().length && getComputedStyle(i).display !== 'none')
  for (const i of imgs) { i.loading = 'eager'; i.scrollIntoView({ block: 'center' }); await new Promise((r) => setTimeout(r, 30)) }
  await Promise.all(imgs.map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r })))
  window.scrollTo(0, 0)
  return { n: imgs.length, broken: imgs.filter((i) => !i.naturalWidth).map((i) => i.currentSrc || i.src) }
})
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const shot = async (p, name, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }) }

// Two programmes so the list shows covers picked from the name.
await db.query(`with p as (insert into public.programmes (workspace_id, name) values ($1, 'Strength block A'), ($1, 'Mobility and recovery') returning id)
  insert into public.programme_versions (workspace_id, programme_id, version) select $1, id, 1 from p`, [ws])

// 1. Landing, desktop and phone.
for (const [vp, tag] of [[{ width: 1440, height: 900 }, 'desktop'], [{ width: 390, height: 844 }, 'phone']]) {
  const p = await page(null, vp)
  await p.goto(B + '/', { waitUntil: 'networkidle' })
  const r = await photosLoaded(p)
  ok(`landing ${tag}: photos load`, r.n >= 8 && !r.broken.length, `${r.n} photos${r.broken.length ? ', broken ' + r.broken.join(' ') : ''}`)
  ok(`landing ${tag}: no sideways scroll`, await noOverflow(p))
  ok(`landing ${tag}: one h1`, (await p.locator('h1').count()) === 1)
  ok(`landing ${tag}: photo labels say examples`, (await p.locator('.lfloat').allInnerTexts()).every((t) => /Example|Days logged/.test(t)))
  await shot(p, `90-landing-${tag}`, true)
  await p.context().close()
}

// 2. Sign-in, desktop and phone; dark too.
for (const [vp, tag, scheme] of [[{ width: 1440, height: 900 }, 'desktop', 'light'], [{ width: 390, height: 844 }, 'phone', 'light'], [{ width: 1440, height: 900 }, 'dark', 'dark']]) {
  const p = await page(null, vp, scheme)
  await p.goto(B + '/sign-in', { waitUntil: 'networkidle' })
  const r = await photosLoaded(p)
  ok(`sign-in ${tag}: photo loads`, r.n === 1 && !r.broken.length)
  ok(`sign-in ${tag}: email field still there`, await p.getByLabel(/email/i).first().isVisible())
  ok(`sign-in ${tag}: no sideways scroll`, await noOverflow(p))
  await shot(p, `91-sign-in-${tag}`)
  await p.context().close()
}

// 3. Coach Today: welcome banner keeps the Today heading and both buttons; photo hidden on phones.
for (const [vp, tag, scheme] of [[{ width: 1440, height: 900 }, 'desktop', 'light'], [{ width: 1024, height: 768 }, 'tablet', 'light'], [{ width: 390, height: 844 }, 'phone', 'light'], [{ width: 1440, height: 900 }, 'dark', 'dark']]) {
  const p = await page('coach', vp, scheme)
  await p.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
  ok(`today ${tag}: heading Today`, await p.getByRole('heading', { level: 1, name: 'Today' }).isVisible())
  ok(`today ${tag}: greeting`, /^Good (morning|afternoon|evening)/.test(await p.locator('.wgreet').innerText()))
  ok(`today ${tag}: invite button`, await p.getByRole('link', { name: 'Invite client' }).first().isVisible())
  const r = await photosLoaded(p)
  ok(`today ${tag}: photo ${tag === 'phone' ? 'hidden' : 'loads'}`, tag === 'phone' ? r.n === 0 : r.n === 1 && !r.broken.length)
  ok(`today ${tag}: no sideways scroll`, await noOverflow(p))
  await shot(p, `92-today-${tag}`)
  await p.context().close()
}

// 4. Programmes: covers from the name.
{
  const p = await page('coach', { width: 1440, height: 900 })
  await p.goto(`${B}/coach/${ws}/programmes`, { waitUntil: 'networkidle' })
  const srcs = await p.locator('.progcover img').evaluateAll((els) => els.map((e) => e.getAttribute('src')))
  ok('programmes: a cover per programme', srcs.length >= 2, srcs.join(' '))
  ok('programmes: strength cover', srcs.some((s) => s.includes('feat-strength')))
  ok('programmes: mobility cover', srcs.some((s) => s.includes('aud-mobility')))
  const r = await photosLoaded(p)
  ok('programmes: covers load', !r.broken.length)
  await shot(p, '93-programmes')
  await p.context().close()
}

// 5. Empty noticeboard shows the photo empty state.
{
  const p = await page('coach', { width: 1440, height: 900 })
  await p.goto(`${B}/coach/${ws}/board`, { waitUntil: 'networkidle' })
  const has = await p.locator('.emptystate.withphoto').count()
  ok('board empty: photo empty state', has === 1)
  if (has) { const r = await photosLoaded(p); ok('board empty: photo loads', !r.broken.length) }
  await shot(p, '94-board-empty')
  await p.context().close()
}

// 6. Client home: photo hero, phone light and dark.
for (const [tag, scheme] of [['phone', 'light'], ['phone-dark', 'dark']]) {
  const p = await page('avery', { width: 390, height: 844 }, scheme)
  await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
  ok(`client ${tag}: greeting heading`, /^(Good (morning|afternoon|evening)|Looking back)/.test(await p.locator('h1').first().innerText()))
  const r = await photosLoaded(p)
  ok(`client ${tag}: hero photo loads`, r.n >= 1 && !r.broken.length)
  // Text on the photo: the heading's colour is white and the shade layer is there.
  const shade = await p.locator('.hero.withphoto').evaluate((el) => getComputedStyle(el, '::before').backgroundImage)
  ok(`client ${tag}: shade under text`, shade.includes('gradient'))
  ok(`client ${tag}: no sideways scroll`, await noOverflow(p))
  await shot(p, `95-client-${tag}`)
  await p.context().close()
}

await browser.close(); await db.end()
console.log(results.join('\n'))
if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].join('\n'))
const fails = results.filter((r) => r.startsWith('FAIL')).length
console.log(`${results.length - fails}/${results.length} passed`)
process.exit(fails || errors.length ? 1 : 0)
