// The public website in a real browser: links and menus go where they say, the hero steps and the product tour
// follow the tab-list keyboard pattern, every product screen loads, the full-size view opens and closes, the client
// slider picks the right plan and cost per client, prices match the founder's price list, cards line up, FAQs open one
// at a time, and nothing scrolls sideways from 360 to 1440 pixels.
// Signed-out page; needs only the app running. Run after reset.sh like the other suites.
import { chromium } from 'playwright'
const B = 'http://localhost:3000'
const errors = [], results = []
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
const browser = await chromium.launch()
const loadAll = (p) => p.evaluate(async () => {
  const all = [...document.querySelectorAll('.mk img')]
  for (const i of all) i.loading = 'eager'
  await Promise.all(all.map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r })))
  return { n: all.length, broken: all.filter((i) => !i.naturalWidth).map((i) => i.currentSrc), noAlt: all.filter((i) => !i.alt).length }
})
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const STOPS = ['clients', 'checkins', 'programmes', 'workouts', 'progress', 'nutrition', 'messages']

for (const [vp, tag] of [[{ width: 1440, height: 900 }, 'desktop'], [{ width: 820, height: 1180 }, 'tablet'], [{ width: 390, height: 844 }, 'phone']]) {
  const ctx = await browser.newContext({ viewport: vp })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  await p.goto(B + '/', { waitUntil: 'networkidle' })

  // Links and menus
  ok(`${tag}: one h1`, (await p.locator('h1').count()) === 1)
  ok(`${tag}: main buttons go to /start and the tour`, (await p.locator('.mk-hero .mk-cta a').evaluateAll((a) => a.map((x) => x.getAttribute('href')).join())) === '/start,#tour')
  const missing = await p.evaluate(() => [...document.querySelectorAll('.mk a[href^="#"]')].map((a) => a.getAttribute('href')).filter((h) => !h.startsWith('#tour-') && !document.querySelector(h)))
  ok(`${tag}: every link on the page has a target`, !missing.length, missing.join())
  if (tag !== 'desktop') {
    const btn = p.locator('.mk-menubtn')
    await btn.click()
    ok(`${tag}: menu lists the sections, the demo and Sign in`, (await p.locator('.mk-sheet li').count()) === 8 && (await p.locator('.mk-sheet a[href="/sign-in"]').isVisible()))
    await p.keyboard.press('Escape')
    ok(`${tag}: Escape closes the menu and returns focus`, !(await p.locator('.mk-sheet').isVisible()) && await btn.evaluate((e) => e === document.activeElement))
    await btn.click(); await p.locator('.mk-sheet a[href="#pricing"]').click()
    await p.waitForFunction(() => Math.abs(document.querySelector('#pricing').getBoundingClientRect().top) < 120, null, { timeout: 5000 }).catch(() => {}) // smooth scrolling takes a moment
    ok(`${tag}: choosing a section closes the menu and goes there`, !(await p.locator('.mk-sheet').isVisible()) && await p.locator('#pricing').evaluate((e) => Math.abs(e.getBoundingClientRect().top) < 120))
  }

  // Hero: three steps, moved on by the visitor
  const steps = p.locator('.mk-steps [role=tab]')
  ok(`${tag}: hero opens on the first of three steps`, (await steps.count()) === 3 && (await steps.nth(0).getAttribute('aria-selected')) === 'true')
  await steps.nth(2).click()
  ok(`${tag}: a step shows the coach's and the client's screen`, (await p.locator('.mk-moment:visible').count()) === 1 && (await p.locator('.mk-moment:visible img').count()) === 2)

  // Tour
  const tabs = p.locator('.mk-tabs [role=tab]')
  ok(`${tag}: seven tour areas`, (await tabs.count()) === 7)
  await tabs.nth(6).click(); await tabs.nth(6).press('ArrowRight')
  ok(`${tag}: arrow keys move between areas and wrap`, (await tabs.nth(0).getAttribute('aria-selected')) === 'true' && await tabs.nth(0).evaluate((e) => e === document.activeElement))
  await tabs.nth(0).press('End')
  ok(`${tag}: End goes to the last area, one panel showing`, (await tabs.nth(6).getAttribute('aria-selected')) === 'true' && (await p.locator('.mk-stop:visible').count()) === 1 && await p.locator('#tour-p-messages').isVisible())
  ok(`${tag}: only the chosen tab is in the tab order`, (await tabs.evaluateAll((t) => t.map((x) => x.tabIndex).join())) === '-1,-1,-1,-1,-1,-1,0')
  const imgs = await loadAll(p)
  ok(`${tag}: product screens load and are described`, imgs.n >= 25 && !imgs.broken.length && !imgs.noAlt, `${imgs.n} images ${imgs.broken.join(' ')}`)
  await p.locator('#tour-p-messages .mk-zoom').click()
  const dlg = p.locator('#tour-p-messages dialog')
  ok(`${tag}: full-size view opens`, await dlg.isVisible() && await dlg.locator('img').evaluate((i) => i.decode().then(() => i.naturalWidth >= 1600)))
  await p.keyboard.press('Escape')
  ok(`${tag}: Escape closes it and returns focus`, !(await dlg.isVisible()) && await p.locator('#tour-p-messages .mk-zoom').evaluate((e) => e === document.activeElement))

  // Client phones
  const row = p.locator('.mk-journey ol'), next = p.getByRole('button', { name: 'Later screens' })
  await row.scrollIntoViewIfNeeded()
  ok(`${tag}: eight client screens, starting at the first`, (await row.locator('li').count()) === 8 && await p.getByRole('button', { name: 'Earlier screens' }).isDisabled())
  await next.click(); await p.waitForTimeout(700)
  ok(`${tag}: the arrow moves the screens on`, (await row.evaluate((e) => e.scrollLeft)) > 100)

  // Pricing
  await p.locator('#pricing').scrollIntoViewIfNeeded(); await p.waitForTimeout(1300)
  const prices = (await p.locator('.plan2 .pprice').allInnerTexts()).map((t) => t.replace(/\s+/g, ''))
  ok(`${tag}: prices match the price list`, prices.join('|') === 'Free|£25/month|£50/month|Let’stalk', prices.join('|'))
  const badge = p.locator('.pfit'), value = p.locator('.psvalue .sr')
  ok(`${tag}: headline`, (await p.locator('#price-h').innerText()) === 'Every feature. Every plan.')
  ok(`${tag}: opens on 25 clients and Pro`, (await badge.innerText()) === 'Best for 25 clients' && (await p.locator('.plan2.fit h3').innerText()) === 'Pro')
  const boxes = () => p.locator('.plans, .plan2, .plan2 .btn, .pperks').evaluateAll((els) => els.map((e) => `${e.offsetTop},${e.offsetHeight},${e.offsetWidth}`).join('|'))
  const before = await boxes()
  const wrong = [], moved = []
  for (const [n, plan, line] of [
    [0, 'Starter', 'Free until you have more than 5 clients.'], [1, 'Starter', 'Coach 1 client for free.'], [5, 'Starter', 'Coach 5 clients for free.'],
    [6, 'Pro', '£4.17'], [25, 'Pro', '£1.00'], [39, 'Pro', '£0.64'], [40, 'Pro', '£0.63'], [41, 'Elite', '£1.22'], [75, 'Elite', '£0.67'],
    [100, 'Elite', '£0.50'], [149, 'Elite', '£0.34'], [150, 'Elite', '£0.33'], [151, 'Enterprise', 'Custom pricing for your coaching business.']]) {
    await p.locator('#clients-n').fill(String(n))
    const want = line.startsWith('£') ? `Coach ${n} clients for just ${line} per client, per month.` : line
    const got = [await p.locator('.plan2.fit h3').allInnerTexts(), await badge.allInnerTexts(), await value.textContent()]
    if (got[0].join() !== plan || got[1].join() !== `Best for ${n} ${n === 1 ? 'client' : 'clients'}` || got[2] !== want) wrong.push(`${n}: ${JSON.stringify(got)}`)
    if ((await boxes()) !== before) moved.push(n)
  }
  ok(`${tag}: plan, badge and cost per client right at 13 client counts`, !wrong.length, wrong.join(' '))
  ok(`${tag}: nothing moves as the recommendation changes`, !moved.length, moved.join(' '))
  const mail = decodeURIComponent(await p.locator('.plan2 a.btn').nth(3).getAttribute('href'))
  ok(`${tag}: Enterprise enquiry carries the client count`, mail.startsWith('mailto:') && mail.includes('Roughly how many clients: 151'), mail)
  await p.locator('#clients-n').fill('40'); await p.waitForTimeout(500)
  ok(`${tag}: shown cost settles on the right figure`, (await p.locator('.psvalue [aria-hidden]').innerText()) === 'Coach 40 clients for just £0.63 per client, per month.')
  ok(`${tag}: three selling points on every card`, (await p.locator('.plan2').evaluateAll((c) => c.map((x) => x.querySelectorAll('.pticks li').length))).join() === '3,3,3,3')
  const buttons = await p.locator('.plan2 a.btn').evaluateAll((a) => a.map((x) => `${x.textContent.trim()} ${x.getAttribute('href').split('&')[0].split('?subject')[0]}`))
  ok(`${tag}: plan buttons keep their destinations`, buttons.join('|') === 'Start for free /start?plan=starter|Grow your business /start?plan=pro|Scale your coaching /start?plan=elite|Speak to our team mailto:info@coachmetric.app', buttons.join('|'))
  ok(`${tag}: four advantages listed`, (await p.locator('.pperk').count()) === 4)
  // Cards sharing a row line up part by part: name, price, description, divider, each point, button.
  const uneven = await p.evaluate(() => {
    const rows = {}
    for (const c of document.querySelectorAll('.plan2')) (rows[c.offsetTop] ??= []).push(c)
    const bad = []
    for (const cards of Object.values(rows)) for (const s of ['h3', '.pprice', '.pblurb', '.pticks', '.pticks li:nth-child(1)', '.pticks li:nth-child(2)', '.pticks li:nth-child(3)', '.btn']) {
      const tops = cards.map((c) => Math.round(c.querySelector(s).getBoundingClientRect().top - c.getBoundingClientRect().top))
      if (Math.max(...tops) - Math.min(...tops) > 1) bad.push(`${s} ${tops}`)
    }
    return bad
  })
  ok(`${tag}: card parts line up`, !uneven.length, uneven.join(' '))

  // FAQs
  const faqs = p.locator('.faq')
  ok(`${tag}: FAQs listed`, (await faqs.count()) >= 10)
  await faqs.nth(0).locator('summary').click(); await faqs.nth(2).locator('summary').click()
  ok(`${tag}: one FAQ open at a time`, (await p.locator('.faq[open]').count()) === 1 && (await faqs.nth(2).getAttribute('open')) !== null)

  ok(`${tag}: no sideways scroll`, await fits(p))
  await ctx.close()
}

// Other widths, phone on its side, and links straight to one tour area.
await Promise.all([[360, 740], [768, 1024], [844, 390], [1024, 768], [1080, 800]].map(async ([width, height]) => {
  const ctx = await browser.newContext({ viewport: { width, height } }), p = await ctx.newPage()
  const stop = STOPS[width % 7]
  await p.goto(`${B}/#tour-${stop}`, { waitUntil: 'networkidle' }); await p.waitForTimeout(900)
  ok(`${width}px: no sideways scroll`, await fits(p))
  ok(`${width}px: link to #tour-${stop} opens that area`, await p.locator(`#tour-p-${stop}`).isVisible())
  const cut = await p.evaluate(() => [...document.querySelectorAll('.mk-nav a, .mk-nav button, .mk-btn, .plan2 .btn')].filter((e) => e.getClientRects().length && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1)).map((e) => e.textContent.trim()))
  ok(`${width}px: no button or menu text is cut off`, !cut.length, cut.join())
  await ctx.close()
}))

// Without scripts the page still says what it is, and shows prices and answers.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false }), p = await ctx.newPage()
  await p.goto(B + '/')
  ok('no scripts: headline, first screens, prices and FAQs are there', await p.locator('h1').isVisible() && await p.locator('.mk-moment img').first().isVisible() && await p.locator('.plan2').first().isVisible() && await p.locator('.faq').first().isVisible())
  ok('no scripts: Get started goes to /start', (await p.locator('.mk-hero .mk-btn').first().getAttribute('href')) === '/start')
  await ctx.close()
}

// What a shared link shows, and that the page stays out of search until the founder wants it found.
{
  const ctx = await browser.newContext(), p = await ctx.newPage(); await p.goto(B + '/')
  const og = await p.locator('meta[property="og:image"]').getAttribute('content'), res = await p.request.get(B + new URL(og).pathname)
  ok('link preview picture loads', res.status() === 200 && /jpeg/.test(res.headers()['content-type']), og)
  ok('page has a description', ((await p.locator('meta[name=description]').getAttribute('content')) ?? '').length > 60)
  ok('still hidden from search engines', /noindex/.test(await p.locator('meta[name=robots]').getAttribute('content')))
  await ctx.close()
}
await browser.close()
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '))
console.log(results.join('\n'))
const failed = results.filter((r) => r.startsWith('FAIL')).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
