// Landing page tour, pricing and FAQs in a real browser: every tour stop shows a loaded screenshot, the tour
// advances on its own and stops when a stop is picked, the client slider picks the right plan, prices match
// the founder's price list, FAQs open one at a time, and nothing scrolls sideways on phone, tablet or desktop.
// Signed-out page; needs only the app running. Run after reset.sh like the other suites.
import { chromium } from 'playwright'
const B = 'http://localhost:3000'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()

for (const [vp, tag] of [[{ width: 1440, height: 900 }, 'desktop'], [{ width: 820, height: 1180 }, 'tablet'], [{ width: 390, height: 844 }, 'phone']]) {
  const ctx = await browser.newContext({ viewport: vp })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  await p.goto(B + '/', { waitUntil: 'networkidle' })
  ok(`${tag}: nav links to tour, pricing and FAQs`, tag === 'phone' || (await p.locator('.lnavlinks a[href="#tour"], .lnavlinks a[href="#pricing"], .lnavlinks a[href="#faq"]').count()) === 3)

  // Tour
  await p.locator('#tour').scrollIntoViewIfNeeded()
  const stops = p.locator('.tourrail button')
  ok(`${tag}: nine tour stops`, (await stops.count()) === 9)
  const imgs = await p.evaluate(async () => {
    const all = [...document.querySelectorAll('.tourshot img')]
    for (const i of all) i.loading = 'eager'
    await Promise.all(all.map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r })))
    return { n: all.length, broken: all.filter((i) => !i.naturalWidth).map((i) => i.currentSrc) }
  })
  ok(`${tag}: tour screenshots load`, imgs.n === 10 && !imgs.broken.length, `${imgs.n} images ${imgs.broken.join(' ')}`)
  ok(`${tag}: tour starts on the first stop`, (await stops.nth(0).getAttribute('aria-current')) === 'step')
  await p.waitForTimeout(7200)
  ok(`${tag}: tour moves on by itself`, (await stops.nth(1).getAttribute('aria-current')) === 'step')
  await stops.nth(8).click()
  ok(`${tag}: picking a stop shows it`, (await p.locator('.tourshot.on.phones').count()) === 1 && /phone/.test(await p.locator('.tourstage figcaption').innerText()))
  ok(`${tag}: picking a stop pauses the tour`, /Play the tour/.test(await p.locator('.tourplay').innerText()))
  await p.waitForTimeout(7000)
  ok(`${tag}: paused tour stays put`, (await stops.nth(8).getAttribute('aria-current')) === 'step')
  await stops.nth(8).press('ArrowRight')
  ok(`${tag}: arrow keys move between stops`, (await stops.nth(0).getAttribute('aria-current')) === 'step')

  // Pricing
  await p.locator('#pricing').scrollIntoViewIfNeeded(); await p.waitForTimeout(1300)
  const prices = (await p.locator('.plan2 .pprice').allInnerTexts()).map((t) => t.replace(/\s+/g, ''))
  ok(`${tag}: prices match the price list`, prices.join('|') === 'Free|£25/month|£50/month|Let’stalk', prices.join('|'))
  const fitAt = async (n) => { await p.locator('#clients-n').fill(String(n)); return p.locator('.plan2.fit h3').innerText() }
  ok(`${tag}: 3 clients fits Starter`, (await fitAt(3)) === 'Starter')
  ok(`${tag}: 5 clients fits Starter`, (await fitAt(5)) === 'Starter')
  ok(`${tag}: 6 clients fits Pro`, (await fitAt(6)) === 'Pro')
  ok(`${tag}: 40 clients fits Pro`, (await fitAt(40)) === 'Pro')
  ok(`${tag}: 41 clients fits Elite`, (await fitAt(41)) === 'Elite')
  ok(`${tag}: 150 clients fits Elite`, (await fitAt(150)) === 'Elite')
  ok(`${tag}: 151 clients fits Enterprise`, (await fitAt(151)) === 'Enterprise')
  ok(`${tag}: one plan marked as the fit`, (await p.locator('.plan2.fit').count()) === 1 && (await p.locator('.pfit').count()) === 1)
  const hrefs = await p.locator('.plan2 a.btn').evaluateAll((a) => a.map((x) => x.getAttribute('href')))
  ok(`${tag}: plan buttons join, Enterprise emails`, hrefs.slice(0, 3).every((h) => h.startsWith('/start')) && hrefs[3].startsWith('mailto:'), hrefs.join(' '))
  ok(`${tag}: plan buttons say Join now`, (await p.locator('.plan2 a.btn').allInnerTexts()).slice(0, 3).every((t) => t.trim() === 'Join now'))

  // FAQs
  const faqs = p.locator('.faq')
  ok(`${tag}: FAQs listed`, (await faqs.count()) >= 10)
  await faqs.nth(0).locator('summary').click(); await faqs.nth(2).locator('summary').click()
  ok(`${tag}: one FAQ open at a time`, (await p.locator('.faq[open]').count()) === 1 && (await faqs.nth(2).getAttribute('open')) !== null)

  ok(`${tag}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await ctx.close()
}

// Reduced motion: the tour does not play by itself.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const p = await ctx.newPage()
  await p.goto(B + '/#tour', { waitUntil: 'networkidle' }); await p.waitForTimeout(7200)
  ok('reduced motion: tour stays on the first stop', (await p.locator('.tourrail button').nth(0).getAttribute('aria-current')) === 'step')
  await ctx.close()
}
await browser.close()
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
const failed = results.filter((r) => r.startsWith('FAIL')).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
