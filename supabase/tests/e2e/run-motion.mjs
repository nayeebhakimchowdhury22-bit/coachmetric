// Interaction layer in a real browser: smooth scroll, sticky nav, Features dropdown (mouse, keyboard, Escape),
// back to top, and that the decorative layer removed in the Dec 2026 redesign (custom cursor, magnetic buttons,
// tilt, pointer spotlight, scroll reveal) stays gone; reduced motion and touch screens get a still page. Run after reset.sh. Invented people only.
// SHOTS=<dir> saves screenshots there.
import { chromium } from 'playwright'
import fs from 'node:fs'
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const page = async (who, opts) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', ...opts })
  if (who) await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies[who], domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  return p
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const tf = (loc) => loc.evaluate((el) => getComputedStyle(el).transform)

// 1. Landing, desktop with a mouse.
const p = await page(null)
await p.goto(B + '/', { waitUntil: 'networkidle' })
ok('smooth scrolling on', (await p.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)) === 'smooth')
ok('no custom cursor ring', (await p.locator('.cursor').count()) === 0)
ok('nothing waits to be scrolled into view', (await p.locator('[data-reveal]').count()) === 0 && (await p.locator('.faqlist').evaluate((el) => getComputedStyle(el).opacity)) === '1')
ok('hero is visible at once', (await p.locator('.mk-hero h1').evaluate((el) => getComputedStyle(el).opacity)) === '1')
const cta = p.locator('.mk-hero .mk-btn').first()
const bb = await cta.boundingBox()
await p.mouse.move(bb.x + bb.width * 0.85, bb.y + bb.height * 0.3); await wait(150)
ok('buttons do not drift toward the pointer', (await tf(cta)) === 'none' && !(await cta.evaluate((el) => el.classList.contains('magnet'))))
await p.mouse.move(10, 600); await wait(250)

// Product dropdown: hover, click, keyboard, Escape.
const menuBtn = p.getByRole('button', { name: 'Product', exact: true })
await menuBtn.hover(); await wait(200)
ok('dropdown opens on hover', (await menuBtn.getAttribute('aria-expanded')) === 'true' && await p.locator('.navdrop').isVisible())
ok('dropdown lists the seven tour areas', (await p.locator('.navdrop a').count()) === 7)
await p.keyboard.press('Escape')
ok('Escape closes it and returns focus', (await menuBtn.getAttribute('aria-expanded')) === 'false' && await menuBtn.evaluate((el) => el === document.activeElement))
await p.mouse.move(10, 600); await wait(250)
await menuBtn.focus(); await p.keyboard.press('ArrowDown'); await wait(100)
ok('arrow key opens it and focuses the first link', await p.evaluate(() => document.activeElement?.closest('.navdrop') !== null))
await p.keyboard.press('Enter'); await wait(1200)
ok('link opens its tour area', await p.evaluate(() => location.hash === '#tour-clients') && await p.locator('#tour-p-clients').isVisible())
ok('menu closed after choosing', (await menuBtn.getAttribute('aria-expanded')) === 'false')

// Sticky nav tightens after scrolling; nav still pinned at the top.
ok('nav marked scrolled', await p.evaluate(() => document.documentElement.classList.contains('scrolled')))
ok('nav pinned to the top', Math.round((await p.locator('.mk-top').boundingBox()).y) === 0)

// Nothing on the page plays or captures scrolling by itself.
const first = p.locator('.mk-steps [role=tab]').first()
await wait(1500); ok('hero waits for the visitor', (await first.getAttribute('aria-selected')) === 'true')
ok('page scroll was never captured', (await p.evaluate(() => getComputedStyle(document.documentElement).overflowY)) !== 'hidden')

// Back to top appears and works.
await p.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })); await wait(800)
const top = p.getByRole('button', { name: 'Back to top' })
ok('back to top visible far down', await top.isVisible())
await top.click(); await wait(1500)
ok('back to top returns to the top', (await p.evaluate(() => scrollY)) < 5)
ok('back to top hides again', !(await top.isVisible()))
await p.context().close()

// 2. Reduced motion: no cursor, nothing hidden, no tilt.
const r = await page(null, { reducedMotion: 'reduce' })
await r.goto(B + '/', { waitUntil: 'networkidle' })
ok('reduced motion: no cursor ring', (await r.locator('.cursor').count()) === 0)
ok('reduced motion: below-fold content visible', (await r.locator('.mk-coaches').evaluate((el) => getComputedStyle(el).opacity)) === '1')
ok('reduced motion: instant scrolling', (await r.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)) === 'auto')
ok('reduced motion: nothing is animating', (await r.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length)) === 0)
await r.locator('.mk-steps [role=tab]').nth(1).click()
ok('reduced motion: steps still work', await r.locator('#hero-p-checkin').isVisible())
await r.context().close()

// 3. Phone (touch): no cursor, page fully visible, back to top above the content.
const m = await page(null, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
await m.goto(B + '/', { waitUntil: 'networkidle' })
ok('phone: no cursor ring', (await m.locator('.cursor').count()) === 0)
ok('phone: no sideways scroll', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
ok('phone: hero shows the coach and client screens side by side to swipe', (await m.locator('.mk-pair').first().evaluate((e) => e.scrollWidth > e.clientWidth + 100)))
await m.context().close()

// 4. Coach portal: still figures, back to top, no cursor ring, menus open on top.
const c = await page('coach')
await c.goto(`${B}/coach/${ws}`, { waitUntil: 'networkidle' })
ok('portal: no cursor ring', (await c.locator('.cursor').count()) === 0)
const kpi = c.locator('.statcard').first()
const kb = await kpi.boundingBox()
await c.mouse.move(kb.x + 30, kb.y + 20); await wait(300)
ok('portal: no spotlight on KPI figures', (await kpi.evaluate((el) => el.style.getPropertyValue('--mx'))) === '')
ok('portal: Today panels visible', (await c.locator('.todaygrid').evaluate((el) => getComputedStyle(el).opacity)) === '1')
ok('portal: back to top present but hidden at the top', (await c.locator('.totop').count()) === 1 && !(await c.locator('.totop').isVisible()))
// Account menu (an existing dropdown) still opens above the page.
await c.locator('.side').getByRole('button', { name: /^e2e-coach/ }).click(); await wait(200)
ok('portal: account dropdown still opens', await c.locator('#cm-account').isVisible())
await c.keyboard.press('Escape')
await c.locator('.topbar').getByRole('button', { name: 'New', exact: true }).click(); await wait(200)
const nb = await c.locator('#cm-new').boundingBox()
ok('portal: New menu opens on top of the cards', await c.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('#cm-new'), { x: nb.x + nb.width / 2, y: nb.y + nb.height - 8 }))
if (SHOTS) await c.screenshot({ path: `${SHOTS}/97-today.png` })
await c.context().close()

await browser.close()
console.log(results.join('\n'))
if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].join('\n'))
const fails = results.filter((x) => x.startsWith('FAIL')).length
console.log(`${results.length - fails}/${results.length} passed`)
process.exit(fails || errors.length ? 1 : 0)
