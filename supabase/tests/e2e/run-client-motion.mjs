// Client portal premium layer in a real browser: full-width desktop frame like the coach portal (Today and
// Check-in in two columns), magnetic hero buttons, tilting hero tiles, card spotlight, scroll reveal, sticky
// top bar, hover feedback, the Log dropdown, custom cursor (mouse only), smooth scrolling and back to top.
// Phones and reduced motion stay still and fully visible. Run after reset.sh. Invented people only.
// SHOTS=<dir> saves screenshots.
import { chromium } from 'playwright'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const AXE = require.resolve('axe-core/axe.min.js')
const { ws, cookies } = JSON.parse(fs.readFileSync('/tmp/e2e-sessions.json', 'utf8'))
const B = 'http://localhost:3000'
const SHOTS = process.env.SHOTS
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const page = async (opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', deviceScaleFactor: SHOTS ? 2 : 1, ...opts })
  await ctx.addCookies([{ name: 'sb-127-auth-token', value: cookies.avery, domain: 'localhost', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(`console: ${m.text()}`) })
  return p
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }) }
const axe = async (p) => {
  await p.addScriptTag({ path: AXE })
  return p.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const out = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
    return out.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
  })
}

// 1. Desktop frame: as wide as the coach portal, with two columns on Today.
const p = await page()
await p.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
const content = await p.locator('.content').boundingBox()
ok('client content uses the full width', content.width > 1100, String(content.width))
const main = await p.locator('.cmain .dailycard').boundingBox(), side = await p.locator('.cside .tasklist').boundingBox()
ok('Today: daily check-in and to-dos side by side', side.x > main.x + main.width - 1 && Math.abs(side.y - main.y) < 4, `${main.x},${main.y} / ${side.x},${side.y}`)
ok('smooth scrolling on', (await p.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)) === 'smooth')
await shot(p, 'client-desktop-today')

// 2. Custom cursor (mouse), hidden until the pointer moves.
ok('cursor ring present but hidden before moving', (await p.locator('.cursor.gone').count()) === 1)
await p.mouse.move(700, 500); await wait(120)
ok('cursor follows the pointer', /700px 500px/.test(await p.locator('.cursor').evaluate((el) => el.style.translate)) && !(await p.locator('.cursor').evaluate((el) => el.classList.contains('gone'))))

// 3. Magnetic hero button.
const cta = p.getByRole('link', { name: 'Log today' })
const bb = await cta.boundingBox()
await p.mouse.move(bb.x + bb.width * 0.9, bb.y + bb.height * 0.2); await wait(150)
ok('hero button is magnetic', await cta.evaluate((el) => el.classList.contains('magnet') && getComputedStyle(el).transform !== 'none'))
await p.mouse.move(700, 600); await wait(200)
ok('it springs back', !(await cta.evaluate((el) => el.classList.contains('magnet'))))

// 4. Tilt on the hero tiles.
const tile = p.locator('.stats3 .stat[data-tilt]').first()
const tb = await tile.boundingBox()
await p.mouse.move(tb.x + tb.width * 0.9, tb.y + tb.height * 0.9); await wait(150)
ok('hero tile tilts toward the pointer', await tile.evaluate((el) => el.classList.contains('tilting') && el.style.getPropertyValue('--ry') !== ''))

// 5. Spotlight on cards.
const card = p.locator('.dailycard')
const cb = await card.boundingBox()
await p.mouse.move(cb.x + 120, cb.y + 80); await wait(150)
ok('card spotlight follows the pointer', (await card.evaluate((el) => el.style.getPropertyValue('--mx'))) === '120px')
ok('spotlight shows on hover', (await card.evaluate((el) => getComputedStyle(el, '::before').opacity)) !== '0')

// 6. Log dropdown.
await p.getByRole('button', { name: 'Log' }).click(); await wait(150)
const items = await p.locator('#cm-new .mitem').allInnerTexts()
ok('Log dropdown lists quick actions', items.length >= 4 && items.some((t) => /Daily check-in/.test(t)) && items.some((t) => /Progress photo/.test(t)), items.join(', '))
await p.keyboard.press('Escape')

// 7. Scroll: reveal, sticky top bar, back to top.
await p.goto(`${B}/c/${ws}/progress`, { waitUntil: 'networkidle' })
const lowCard = p.locator('.content .card[data-reveal]').last()
ok('cards below the fold wait to reveal', await lowCard.evaluate((el) => !el.classList.contains('in')))
await p.mouse.wheel(0, 3000); await wait(1200)
ok('they appear once scrolled to', await lowCard.evaluate((el) => el.classList.contains('in')))
const top = await p.locator('.topbar').boundingBox()
ok('top bar stays at the top when scrolled', top.y <= 1 && await p.evaluate(() => document.documentElement.classList.contains('scrolled')))
const up = p.getByRole('button', { name: 'Back to top' })
ok('back to top appears far down', await up.isVisible())
await up.click(); await wait(1200)
ok('back to top returns to the top', (await p.evaluate(() => scrollY)) < 5)

// 8. Check-in page in two columns.
await p.goto(`${B}/c/${ws}/checkin`, { waitUntil: 'networkidle' })
const cols = await p.locator('.cols2 > div').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().x))
ok('Check-in: form and past check-ins side by side', cols.length === 2 && cols[1] > cols[0] + 400, cols.join(','))
ok('desktop client pages have no serious accessibility issues', !(await axe(p)).length)

// 9. Phone: one column, no cursor, to-dos above the daily check-in.
const ph = await page({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
await ph.goto(`${B}/c/${ws}`, { waitUntil: 'networkidle' })
const pt = await ph.locator('.tasklist').boundingBox(), pd = await ph.locator('.dailycard').boundingBox()
ok('phone: to-dos sit above the daily check-in', pt.y + pt.height <= pd.y + 1)
ok('phone: no custom cursor', (await ph.locator('.cursor').count()) === 0)
ok('phone: hero button full width-ish', (await ph.getByRole('link', { name: 'Log today' }).boundingBox()).width > 250)
await shot(ph, 'client-phone-today')

// 10. Reduced motion: still and fully visible.
const rm = await page({ reducedMotion: 'reduce' })
await rm.goto(`${B}/c/${ws}/progress`, { waitUntil: 'networkidle' })
ok('reduced motion: everything visible straight away', (await rm.locator('.content .card').evaluateAll((els) => els.every((e) => getComputedStyle(e).opacity === '1'))))
ok('reduced motion: no custom cursor', (await rm.locator('.cursor').count()) === 0)

ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
console.log(results.some((x) => x.startsWith('FAIL')) ? 'SOME FAILED' : 'ALL PASSED')
await browser.close()
